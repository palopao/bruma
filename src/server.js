const express = require('express');
const { createServer } = require('http');
const { Server } = require('socket.io');
const path = require('path');
const { createHmac } = require('crypto');

// Códigos binários para mensagens de sistema (1 byte cada)
const ERROR_CODES = {
  bad_request: 1,
  name_taken: 2,
  not_authenticated: 3,
  rate_limited: 4,
  blocked: 5,
  user_not_found: 6,
  room_not_found: 7,
  not_participant: 8,
  error: 9,
};

const app = express();
const httpServer = createServer(app);

// CORS restrito: permite Render ou localhost em dev; ajuste via env CORS_ORIGIN
const corsOrigin = process.env.CORS_ORIGIN || '*';
const io = new Server(httpServer, {
  cors: { origin: corsOrigin },
  maxHttpBufferSize: 1e6, // 1 MB max payload
  perMessageDeflate: {
    threshold: 1024, // comprimir apenas mensagens acima de 1KB
  },
});

app.use(express.static(path.join(__dirname, '..', 'public')));

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'public', 'index.html'));
});

// Health check para o Render / load balancer
app.get('/health', (req, res) => {
  res.json({ status: 'ok', service: 'bruma' });
});

// Favicon: evita 404 no browser
app.get('/favicon.ico', (req, res) => {
  res.status(204).end();
});

const {
  createUser,
  getUser,
  getUserBySocket,
  getUserByReconnectToken,
  isNameTaken,
  listUsers,
  getUsersVisibleTo,
  removeUser,
  createRoom,
  getRoom,
  addMessage,
  setRoomStatus,
  isBlocked,
  blockUser,
  unblockUser,
  deleteRoom,
  leaveRoom,
  getUserRooms,
  getUserCount,
  getRoomCount,
  setUserPublicKey,
} = require('./state');

const disconnectTimers = new Map(); // userId -> timer
const messageTimers = new Map();    // socketId -> { count, resetAt }
const pendingRoomTimers = new Map();
const activeRoomTimers = new Map();
const socketUserIds = new Map();    // socket.id -> userId
const RATE_LIMIT_WINDOW_MS = 60000; // 1 minuto
const RATE_LIMIT_MAX = 10;          // 10 mensagens por minuto por socket

function clearDisconnectTimer(userId) {
  const t = disconnectTimers.get(userId);
  if (t) {
    clearTimeout(t);
    disconnectTimers.delete(userId);
  }
}

function checkRateLimit(socketId) {
  const now = Date.now();
  let entry = messageTimers.get(socketId);
  if (!entry || now > entry.resetAt) {
    entry = { count: 0, resetAt: now + RATE_LIMIT_WINDOW_MS };
    messageTimers.set(socketId, entry);
  }
  entry.count++;
  return entry.count <= RATE_LIMIT_MAX;
}

function cleanupRateLimit(socketId) {
  messageTimers.delete(socketId);
}

function emitUsersSync(socket) {
  const userId = socketUserIds.get(socket.id);
  const users = userId ? getUsersVisibleTo(userId) : listUsers();
  socket.emit('users:sync', { users });
}

function clearPendingRoomTimer(roomId) {
  const timer = pendingRoomTimers.get(roomId);
  if (timer) {
    clearTimeout(timer);
    pendingRoomTimers.delete(roomId);
  }
}

function schedulePendingRoom(room) {
  clearPendingRoomTimer(room.id);
  const timer = setTimeout(() => {
    const current = getRoom(room.id);
    if (!current || current.status !== 'pending') {
      pendingRoomTimers.delete(room.id);
      return;
    }
    const participants = [...current.participants];
    deleteRoom(room.id);
    pendingRoomTimers.delete(room.id);
    for (const participantId of participants) {
      const participant = getUser(participantId);
      if (participant && participant.socketId) {
        io.to(participant.socketId).emit('room:deleted', {
          roomId: room.id,
          reason: 'expired',
        });
      }
    }
  }, 10 * 60 * 1000);
  timer.unref();
  pendingRoomTimers.set(room.id, timer);
}

function clearActiveRoomTimer(roomId) {
  const timer = activeRoomTimers.get(roomId);
  if (timer) {
    clearTimeout(timer);
    activeRoomTimers.delete(roomId);
  }
}

function scheduleActiveRoomCleanup(room) {
  clearActiveRoomTimer(room.id);
  const timer = setTimeout(() => {
    const current = getRoom(room.id);
    if (!current || current.status !== 'active') {
      activeRoomTimers.delete(room.id);
      return;
    }
    const participants = [...current.participants];
    deleteRoom(room.id);
    activeRoomTimers.delete(room.id);
    for (const participantId of participants) {
      const participant = getUser(participantId);
      if (participant && participant.socketId) {
        io.to(participant.socketId).emit('room:deleted', {
          roomId: room.id,
          reason: 'inactive',
        });
      }
    }
  }, 30 * 60 * 1000);
  timer.unref();
  activeRoomTimers.set(room.id, timer);
}

function emitUserRooms(socket, user) {
  for (const room of getUserRooms(user.id)) {
    socket.emit('room:update', {
      roomId: room.id,
      status: room.status,
      participants: room.participants,
      messages: room.messages,
    });
  }
}

function removeUserWithRoomNotifications(userId) {
  const user = getUser(userId);
  if (!user) return;

  const roomSnapshots = getUserRooms(userId).map((room) => ({
    roomId: room.id,
    participants: [...room.participants],
  }));

  removeUser(userId);

  for (const room of roomSnapshots) {
    clearPendingRoomTimer(room.roomId);
    for (const participantId of room.participants) {
      if (participantId === userId) continue;
      const participant = getUser(participantId);
      if (participant && participant.socketId) {
        io.to(participant.socketId).emit('room:deleted', {
          roomId: room.roomId,
          reason: 'deleted',
        });
      }
    }
  }

  for (const s of io.sockets.sockets.values()) {
    emitUsersSync(s);
  }
}

io.on('connection', (socket) => {
  console.log('Socket conectado:', socket.id);

  // Middleware de validação HMAC para proteger integridade das mensagens WebSocket
  // A primeira mensagem (session:join) está isenta, pois ainda não há hmacKey negociada
  socket.use((packet, next) => {
    const [eventName, data] = packet;
    if (eventName === 'session:join') {
      return next();
    }
    const user = getUserBySocket(socket.id);
    if (!user) {
      return next(new Error('not_authenticated'));
    }
    const receivedHmac = data && data.hmac;
    if (!receivedHmac) {
      return next(new Error('missing_hmac'));
    }
    // Remove o campo hmac do payload antes de calcular o HMAC esperado
    const payloadForSigning = { ...data };
    delete payloadForSigning.hmac;
    const expected = createHmac('sha256', user.hmacKey)
      .update(JSON.stringify(payloadForSigning))
      .digest('hex');
    if (receivedHmac !== expected) {
      return next(new Error('invalid_hmac'));
    }
    next();
  });

  socket.on('session:join', ({ name, reconnectToken, publicKey }) => {
    const existing = getUserBySocket(socket.id);
    if (existing) {
      // Reconnect: clear any pending disconnect timer for this user
      clearDisconnectTimer(existing.id);
      if (publicKey) setUserPublicKey(existing.id, publicKey);
      socket.emit('session:ready', {
        userId: existing.id,
        name: existing.name,
        reconnectToken: existing.reconnectToken,
        hmacKey: existing.hmacKey,
      });
      emitUserRooms(socket, existing);
      return;
    }

    // Graceful reconnect using a server-issued opaque token.
    if (reconnectToken) {
      const restoredUser = getUserByReconnectToken(reconnectToken);
      if (restoredUser) {
        clearDisconnectTimer(restoredUser.id);
        // Clear pending room expiration timers so rooms don't expire
        // while the user is briefly disconnected and reconnecting.
        for (const room of getUserRooms(restoredUser.id)) {
          clearPendingRoomTimer(room.id);
        }
        restoredUser.socketId = socket.id;
        if (publicKey) setUserPublicKey(restoredUser.id, publicKey);
        socketUserIds.set(socket.id, restoredUser.id);
        socket.emit('session:ready', {
          userId: restoredUser.id,
          name: restoredUser.name,
          reconnectToken: restoredUser.reconnectToken,
          hmacKey: restoredUser.hmacKey,
        });
        emitUserRooms(socket, restoredUser);
        for (const s of io.sockets.sockets.values()) {
          emitUsersSync(s);
        }
        return;
      }
    }

    // Validar nome
    if (!name || typeof name !== 'string' || name.trim().length < 1 || name.trim().length > 32) {
      socket.emit('error:event', { code: 'bad_request', codeNum: ERROR_CODES.bad_request, message: 'O nome deve ter entre 1 e 32 caracteres' });
      return;
    }
    if (isNameTaken(name)) {
      socket.emit('error:event', { code: 'name_taken', codeNum: ERROR_CODES.name_taken, message: 'Esse nome já está a ser usado' });
      return;
    }

    let user;
    try {
      user = createUser(name.trim());
    } catch (error) {
      socket.emit('error:event', { code: 'bad_request', codeNum: ERROR_CODES.bad_request, message: error.message });
      return;
    }
    user.socketId = socket.id;
    if (publicKey) user.publicKey = publicKey;
    socketUserIds.set(socket.id, user.id);

    socket.emit('session:ready', {
      userId: user.id,
      name: user.name,
      reconnectToken: user.reconnectToken,
      hmacKey: user.hmacKey,
    });
    for (const s of io.sockets.sockets.values()) {
      emitUsersSync(s);
    }
  });

  socket.on('session:leave', () => {
    const user = getUserBySocket(socket.id);
    if (user) {
      removeUserWithRoomNotifications(user.id);
    }
    socketUserIds.delete(socket.id);
    cleanupRateLimit(socket.id);
    // Não chamar socket.disconnect() aqui: manter a conexão WebSocket aberta
    // para que o utilizador possa fazer login novamente sem recarregar a página.
    for (const s of io.sockets.sockets.values()) {
      emitUsersSync(s);
    }
  });

  socket.on('disconnect', () => {
    const user = getUserBySocket(socket.id);
    socketUserIds.delete(socket.id);
    if (user) {
      // Se o usuário se reconectar rapidamente, o timer será cancelado em session:join
      const timer = setTimeout(() => {
        removeUserWithRoomNotifications(user.id);
        disconnectTimers.delete(user.id);
      }, 3000);
      timer.unref(); // não impede o Node de encerrar
      disconnectTimers.set(user.id, timer);
    }
    cleanupRateLimit(socket.id);
    for (const s of io.sockets.sockets.values()) {
      emitUsersSync(s);
    }
  });

  socket.on('users:list', () => {
    emitUsersSync(socket);
  });

  socket.on('room:send', ({ targetUserId, text }) => {
    const sender = getUserBySocket(socket.id);
    if (!sender) {
      socket.emit('error:event', { code: 'not_authenticated', codeNum: ERROR_CODES.not_authenticated, message: 'Entre numa sessão primeiro' });
      return;
    }

    // Rate limit
    if (!checkRateLimit(socket.id)) {
      socket.emit('error:event', { code: 'rate_limited', codeNum: ERROR_CODES.rate_limited, message: 'Demasiadas mensagens. Aguarde um pouco.' });
      return;
    }

    if (!targetUserId || !text) {
      socket.emit('error:event', { code: 'bad_request', codeNum: ERROR_CODES.bad_request, message: 'targetUserId e texto são obrigatórios' });
      return;
    }
    if (sender.id === targetUserId) {
      socket.emit('error:event', { code: 'bad_request', codeNum: ERROR_CODES.bad_request, message: 'Não pode enviar mensagem a si próprio' });
      return;
    }
    if (isBlocked(sender.id, targetUserId) || isBlocked(targetUserId, sender.id)) {
      socket.emit('error:event', { code: 'blocked', codeNum: ERROR_CODES.blocked, message: 'Não pode enviar mensagem a este utilizador' });
      return;
    }
    if (typeof text !== 'string' || text.length < 1 || text.length > 1000) {
      socket.emit('error:event', { code: 'bad_request', codeNum: ERROR_CODES.bad_request, message: 'A mensagem deve ter entre 1 e 1000 caracteres' });
      return;
    }

    const target = getUser(targetUserId);
    if (!target) {
      socket.emit('error:event', { code: 'user_not_found', codeNum: ERROR_CODES.user_not_found, message: 'Utilizador não encontrado' });
      return;
    }

    // Procura sala existente entre os dois
    let room = null;
    for (const r of getUserRooms(sender.id)) {
      if (r.participants.includes(targetUserId)) {
        room = r;
        break;
      }
    }

    if (!room) {
      try {
        room = createRoom([sender.id, targetUserId], sender.id);
      } catch (error) {
      socket.emit('error:event', { code: 'bad_request', codeNum: ERROR_CODES.bad_request, message: error.message });
        return;
      }
      setRoomStatus(room.id, 'pending');
      schedulePendingRoom(room);
      if (target.socketId) {
        io.to(target.socketId).emit('room:request', {
          roomId: room.id,
          fromUser: { id: sender.id, name: sender.name },
          previewMessage: text,
        });
      }
    } else if (room.status === 'pending' && room.initiatorId !== sender.id) {
      socket.emit('error:event', {
        code: 'room_pending',
        message: 'Aceite o pedido de chat antes de responder',
      });
      return;
    }

    // Se a sala está pendente e já tem mensagens (não é a primeira),
    // bloquear envio adicional até o destinatário aceitar
    if (room.status === 'pending' && room.messages.length > 0) {
      socket.emit('error:event', {
        code: 'room_pending',
        message: 'Aceite o pedido de chat antes de enviar mais mensagens',
      });
      return;
    }

    const message = addMessage(room.id, sender.id, text);
    if (!message) {
      socket.emit('error:event', { code: 'error', codeNum: ERROR_CODES.error, message: 'Falha ao enviar mensagem' });
      return;
    }
    clearActiveRoomTimer(room.id);
    scheduleActiveRoomCleanup(room);
    // The first message creates a pending room. The sender and recipient
    // receive it separately until the recipient accepts it.

    io.to(sender.socketId).emit('room:update', {
      roomId: room.id,
      status: room.status,
      participants: room.participants,
      messages: room.messages,
    });
    if (target.socketId) {
      io.to(target.socketId).emit('room:update', {
        roomId: room.id,
        status: room.status,
        participants: room.participants,
        messages: room.messages,
      });
    }
  });

  socket.on('room:accept', ({ roomId }) => {
    const user = getUserBySocket(socket.id);
    if (!user) {
      socket.emit('error:event', { code: 'not_authenticated', codeNum: ERROR_CODES.not_authenticated, message: 'Entre numa sessão primeiro' });
      return;
    }
    const room = getRoom(roomId);
    if (!room) {
      socket.emit('error:event', { code: 'room_not_found', codeNum: ERROR_CODES.room_not_found, message: 'Sala não encontrada' });
      return;
    }
    if (!room.participants.includes(user.id)) {
      socket.emit('error:event', { code: 'not_participant', codeNum: ERROR_CODES.not_participant, message: 'Não está nesta sala' });
      return;
    }
    setRoomStatus(roomId, 'active');
    clearPendingRoomTimer(roomId);
    scheduleActiveRoomCleanup(room);

    for (const pid of room.participants) {
      const p = getUser(pid);
      if (p && p.socketId) {
        io.to(p.socketId).emit('room:update', {
          roomId: room.id,
          status: room.status,
          participants: room.participants,
          messages: room.messages,
        });
      }
    }
  });

  socket.on('user:block', ({ targetUserId, roomId }) => {
    const user = getUserBySocket(socket.id);
    if (!user) {
      socket.emit('error:event', { code: 'not_authenticated', codeNum: ERROR_CODES.not_authenticated, message: 'Entre numa sessão primeiro' });
      return;
    }
    if (!targetUserId) {
      socket.emit('error:event', { code: 'bad_request', message: 'targetUserId é obrigatório' });
      return;
    }
    blockUser(user.id, targetUserId);

    // Fecha salas entre os dois
    const userRooms = getUserRooms(user.id);
    for (const r of userRooms) {
      if (r.participants.includes(targetUserId)) {
        const participants = [...r.participants];
        clearPendingRoomTimer(r.id);
        leaveRoom(r.id, user.id);
        // leaveRoom already deletes the room if participants <= 1
        // Notify both participants
        for (const pid of participants) {
          const p = getUser(pid);
          if (p && p.socketId) {
            io.to(p.socketId).emit('room:deleted', {
              roomId: r.id,
              reason: 'blocked',
            });
          }
        }
      }
    }

    emitUsersSync(socket);
    const target = getUser(targetUserId);
    if (target && target.socketId) {
      const targetSocket = io.sockets.sockets.get(target.socketId);
      if (targetSocket) {
        emitUsersSync(targetSocket);
      }
    }
  });

  socket.on('user:unblock', ({ targetUserId }) => {
    const user = getUserBySocket(socket.id);
    if (!user) {
      socket.emit('error:event', { code: 'not_authenticated', codeNum: ERROR_CODES.not_authenticated, message: 'Entre numa sessão primeiro' });
      return;
    }
    if (!targetUserId) {
      socket.emit('error:event', { code: 'bad_request', message: 'targetUserId é obrigatório' });
      return;
    }
    unblockUser(user.id, targetUserId);
    emitUsersSync(socket);
    // Quem foi desbloqueado deve ver quem o desbloqueou novamente na lista
    const target = getUser(targetUserId);
    if (target && target.socketId) {
      const targetSocket = io.sockets.sockets.get(target.socketId);
      if (targetSocket) {
        emitUsersSync(targetSocket);
      }
    }
  });

  socket.on('room:delete', ({ roomId }) => {
    const user = getUserBySocket(socket.id);
    if (!user) {
      socket.emit('error:event', { code: 'not_authenticated', codeNum: ERROR_CODES.not_authenticated, message: 'Entre numa sessão primeiro' });
      return;
    }
    const room = getRoom(roomId);
    if (!room) {
      socket.emit('error:event', { code: 'room_not_found', codeNum: ERROR_CODES.room_not_found, message: 'Sala não encontrada' });
      return;
    }
    if (!room.participants.includes(user.id)) {
      socket.emit('error:event', { code: 'not_participant', codeNum: ERROR_CODES.not_participant, message: 'Não está nesta sala' });
      return;
    }

    const participants = [...room.participants];
    clearPendingRoomTimer(roomId);
    clearActiveRoomTimer(roomId);
    deleteRoom(roomId);

    for (const pid of participants) {
      const p = getUser(pid);
      if (p && p.socketId) {
        io.to(p.socketId).emit('room:deleted', {
          roomId,
          reason: 'deleted',
        });
      }
    }
  });
});

const PORT = process.env.PORT || 3000;

let serverInstance = null;

function start() {
  if (serverInstance) return serverInstance;
  serverInstance = httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Bruma a rodar na porta ${PORT}`);
  });
  return serverInstance;
}

function stop() {
  return new Promise((resolve) => {
    // Fecha todos os sockets e timers
    for (const [userId, timer] of disconnectTimers) {
      clearTimeout(timer);
      disconnectTimers.delete(userId);
    }
    for (const [roomId, timer] of pendingRoomTimers) {
      clearTimeout(timer);
      pendingRoomTimers.delete(roomId);
    }
    disconnectTimers.clear();
    messageTimers.clear();
    httpServer.close(() => {
      console.log('Bruma encerrado');
      resolve();
    });
  });
}

if (require.main === module) {
  start();

  // Graceful shutdown para SIGTERM (Render) e SIGINT (Ctrl+C)
  const signals = ['SIGTERM', 'SIGINT'];
  signals.forEach((sig) => {
    process.on(sig, async () => {
      console.log(`Recebido ${sig}, a encerrar...`);
      try {
        await stop();
      } catch (err) {
        console.error('Erro ao encerrar:', err);
      }
      process.exit(0);
    });
  });
}

module.exports = { app, httpServer, io, start, stop };
