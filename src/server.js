const express = require('express');
const { createServer } = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const httpServer = createServer(app);

// CORS restrito: permite Render ou localhost em dev; ajuste via env CORS_ORIGIN
const corsOrigin = process.env.CORS_ORIGIN || '*';
const io = new Server(httpServer, {
  cors: { origin: corsOrigin },
  maxHttpBufferSize: 1e6, // 1 MB max payload
});

app.use(express.static(path.join(__dirname, '..', 'public')));

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'public', 'index.html'));
});

// Health check para o Render / load balancer
app.get('/health', (req, res) => {
  res.json({ status: 'ok', service: 'bruma' });
});

const {
  createUser,
  getUser,
  getUserBySocket,
  listUsers,
  removeUser,
  createRoom,
  getRoom,
  addMessage,
  setRoomStatus,
  isBlocked,
  blockUser,
  deleteRoom,
  leaveRoom,
  getUserRooms,
  getUserCount,
  getRoomCount,
} = require('./state');

const disconnectTimers = new Map(); // userId -> timer
const messageTimers = new Map();    // socketId -> { count, resetAt }
const RATE_LIMIT_WINDOW_MS = 60000; // 1 minuto
const RATE_LIMIT_MAX = 30;          // 30 mensagens por minuto por socket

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

io.on('connection', (socket) => {
  console.log('Socket conectado:', socket.id);

  socket.on('session:join', ({ name }) => {
    const existing = getUserBySocket(socket.id);
    if (existing) {
      // Reconnect: clear any pending disconnect timer for this user
      clearDisconnectTimer(existing.id);
      socket.emit('session:ready', {
        userId: existing.id,
        name: existing.name,
      });
      return;
    }

    // Validar nome
    if (!name || typeof name !== 'string' || name.trim().length < 1 || name.trim().length > 32) {
      socket.emit('error:event', { code: 'bad_request', message: 'Name must be 1-32 characters' });
      return;
    }

    const user = createUser(name.trim());
    user.socketId = socket.id;

    socket.emit('session:ready', {
      userId: user.id,
      name: user.name,
    });
    io.emit('users:sync', { users: listUsers() });
  });

  socket.on('session:leave', () => {
    const user = getUserBySocket(socket.id);
    if (user) {
      removeUser(user.id);
      io.emit('users:sync', { users: listUsers() });
    }
    // Não chamar socket.disconnect() aqui para não disparar o handler 'disconnect'
    // e criar timer duplo. Apenas fecha o socket do lado do cliente.
    socket.disconnect(true);
  });

  socket.on('disconnect', () => {
    const user = getUserBySocket(socket.id);
    if (user) {
      // Se o usuário se reconectar rapidamente, o timer será cancelado em session:join
      const timer = setTimeout(() => {
        removeUser(user.id);
        io.emit('users:sync', { users: listUsers() });
        disconnectTimers.delete(user.id);
      }, 5000);
      timer.unref(); // não impede o Node de encerrar
      disconnectTimers.set(user.id, timer);
    }
    cleanupRateLimit(socket.id);
  });

  socket.on('users:list', () => {
    socket.emit('users:sync', { users: listUsers() });
  });

  socket.on('room:send', ({ targetUserId, text }) => {
    const sender = getUserBySocket(socket.id);
    if (!sender) {
      socket.emit('error:event', { code: 'not_authenticated', message: 'Join a session first' });
      return;
    }

    // Rate limit
    if (!checkRateLimit(socket.id)) {
      socket.emit('error:event', { code: 'rate_limited', message: 'Too many messages. Slow down.' });
      return;
    }

    if (!targetUserId || !text) {
      socket.emit('error:event', { code: 'bad_request', message: 'targetUserId and text are required' });
      return;
    }
    if (sender.id === targetUserId) {
      socket.emit('error:event', { code: 'bad_request', message: 'Cannot message yourself' });
      return;
    }
    if (isBlocked(sender.id, targetUserId) || isBlocked(targetUserId, sender.id)) {
      socket.emit('error:event', { code: 'blocked', message: 'You cannot message this user' });
      return;
    }
    if (typeof text !== 'string' || text.length < 1 || text.length > 1000) {
      socket.emit('error:event', { code: 'bad_request', message: 'Message must be 1-1000 characters' });
      return;
    }

    const target = getUser(targetUserId);
    if (!target) {
      socket.emit('error:event', { code: 'user_not_found', message: 'Target user not found' });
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
      room = createRoom([sender.id, targetUserId], sender.id);
      setRoomStatus(room.id, 'pending');
      if (target.socketId) {
        io.to(target.socketId).emit('room:request', {
          roomId: room.id,
          fromUser: { id: sender.id, name: sender.name },
          previewMessage: text,
        });
      }
    }

    const message = addMessage(room.id, sender.id, text);
    if (!message) {
      socket.emit('error:event', { code: 'error', message: 'Failed to send message' });
      return;
    }
    setRoomStatus(room.id, 'active');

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
      socket.emit('error:event', { code: 'not_authenticated', message: 'Join a session first' });
      return;
    }
    const room = getRoom(roomId);
    if (!room) {
      socket.emit('error:event', { code: 'room_not_found', message: 'Room not found' });
      return;
    }
    if (!room.participants.includes(user.id)) {
      socket.emit('error:event', { code: 'not_participant', message: 'You are not in this room' });
      return;
    }
    setRoomStatus(roomId, 'active');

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
      socket.emit('error:event', { code: 'not_authenticated', message: 'Join a session first' });
      return;
    }
    if (!targetUserId) {
      socket.emit('error:event', { code: 'bad_request', message: 'targetUserId is required' });
      return;
    }
    blockUser(user.id, targetUserId);

    // Fecha salas entre os dois
    const userRooms = getUserRooms(user.id);
    for (const r of userRooms) {
      if (r.participants.includes(targetUserId)) {
        leaveRoom(r.id, user.id);
        // leaveRoom already deletes the room if participants <= 1
        // Notify both participants
        for (const pid of r.participants) {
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

    io.to(user.socketId).emit('users:sync', { users: listUsers() });
    const target = getUser(targetUserId);
    if (target && target.socketId) {
      io.to(target.socketId).emit('users:sync', { users: listUsers() });
    }
  });

  socket.on('room:delete', ({ roomId }) => {
    const user = getUserBySocket(socket.id);
    if (!user) {
      socket.emit('error:event', { code: 'not_authenticated', message: 'Join a session first' });
      return;
    }
    const room = getRoom(roomId);
    if (!room) {
      socket.emit('error:event', { code: 'room_not_found', message: 'Room not found' });
      return;
    }
    if (!room.participants.includes(user.id)) {
      socket.emit('error:event', { code: 'not_participant', message: 'You are not in this room' });
      return;
    }

    const participants = [...room.participants];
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
    console.log(`Bruma rodando na porta ${PORT}`);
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
      console.log(`Recebido ${sig}, encerrando...`);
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
