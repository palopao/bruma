/**
 * App entry point for Bruma chat.
 * Orchestrates socket-client.js and ui.js.
 */

import {
  init as socketInit,
  join as socketJoin,
  requestUsers as socketRequestUsers,
  sendMessage as socketSendMessage,
  acceptRoom as socketAcceptRoom,
  blockUser as socketBlockUser,
  unblockUser as socketUnblockUser,
  deleteRoom as socketDeleteRoom,
  leaveSession as socketLeaveSession,
  disconnect as socketDisconnect,
  getMyUser as socketGetMyUser,
  getStoredSession,
  clearStoredSession,
} from './socket-client.js';

import {
  els,
  showLogin,
  hideLogin,
  showApp,
  setMyInfo,
  clearMyInfo,
  renderUsers,
  renderPendingRequests,
  setRoomContext,
  openChat,
  closeChat,
  setPeerInfo,
  clearChat,
  setInputEnabled,
  renderMessages,
  setMessageCounter,
  showEmptyChat,
  hideEmptyChat,
  showRequest,
  hideRequest,
  showToast,
  showConfirm,
  onSendMessage,
  onBlock,
  onDelete,
  onLeave,
  onRequestAccept,
  onRequestBlock,
  onAcceptPending,
  MAX_MESSAGES,
  escapeHtml,
} from './ui.js';

// --- Application state ---
let activeRoomId = null;
let activePeerId = null;
let users = [];
const roomsById = new Map(); // roomId -> { id, participants, messages, status }
const blockedLocally = new Set(); // userIds blocked by me (this session)
const unreadByRoom = new Map();

/* --- Socket callbacks --- */

function onConnect() {
  const stored = getStoredSession();
  // Session restore is handled inside socket-client on connect
}

function onDisconnect() {
  showToast('Ligação perdida. A tentar reconectar…');
}

function onSessionReady({ userId, name }) {
  setMyInfo(name);
  hideLogin();
  showApp();
  socketRequestUsers();
}

function onError({ code, message }) {
  showToast(message || code, 'error');
}

function onUsersSync(userList) {
  users = userList;
  setRoomContext(roomsById, unreadByRoom);
  renderUsers(users, socketGetMyUser()?.id, activePeerId, blockedLocally);
}

function onRoomRequest({ roomId, fromUser, previewMessage }) {
  roomsById.set(roomId, {
    id: roomId,
    participants: [socketGetMyUser()?.id, fromUser.id].filter(Boolean),
    messages: [],
    status: 'pending',
    initiatorId: fromUser.id,
  });
  unreadByRoom.set(roomId, (unreadByRoom.get(roomId) || 0) + 1);
  activeRoomId = roomId;
  activePeerId = fromUser.id;
  openChat();
  setPeerInfo(fromUser.name, 'pending');
  clearChat();
  showRequest(fromUser.name, previewMessage);
  setInputEnabled(false);
  setRoomContext(roomsById, unreadByRoom);
  renderUsers(users, socketGetMyUser()?.id, activePeerId, blockedLocally);
  renderPendingRequests(roomsById, users, socketGetMyUser()?.id);
}

function onRoomUpdate({ roomId, status, participants, messages }) {
  const existingRoom = roomsById.get(roomId);
  const initiatorId = existingRoom?.initiatorId
    || (status === 'pending' ? latestMessage?.senderId : undefined);
  roomsById.set(roomId, {
    id: roomId,
    participants,
    messages,
    status,
    initiatorId,
  });

  openChat();
  const latestMessage = messages[messages.length - 1];
  if (latestMessage && latestMessage.senderId !== socketGetMyUser()?.id) {
    if (activeRoomId !== roomId) {
      unreadByRoom.set(roomId, (unreadByRoom.get(roomId) || 0) + 1);
    } else {
      unreadByRoom.set(roomId, 0);
    }
  }
  activeRoomId = roomId;
  const peerId = participants.find((p) => p !== socketGetMyUser()?.id);
  if (peerId) {
    activePeerId = peerId;
    const u = users.find((x) => x.id === peerId);
    if (u) setPeerInfo(u.name, status);
    else setPeerInfo(peerId, status);
  } else {
    setPeerInfo('Unknown', status);
  }

  setMessageCounter(messages.length);
  if (status === 'active') hideRequest();
  hideEmptyChat();
  const canSend = status === 'active'
    || latestMessage?.senderId === socketGetMyUser()?.id;
  setInputEnabled(canSend);
  if (status === 'pending' && latestMessage && latestMessage.senderId !== socketGetMyUser()?.id) {
    const peer = users.find((u) => u.id === peerId);
    showRequest(peer?.name || 'Alguém', latestMessage.text);
  }
  renderMessages(messages, socketGetMyUser()?.id);
  setRoomContext(roomsById, unreadByRoom);
  renderUsers(users, socketGetMyUser()?.id, activePeerId, blockedLocally);
  renderPendingRequests(roomsById, users, socketGetMyUser()?.id);
}

function onRoomDeleted({ roomId, reason }) {
  roomsById.delete(roomId);
  if (activeRoomId === roomId) {
    showToast(reason === 'blocked' ? 'A conversa foi bloqueada.' : 'Conversa eliminada.');
    closeChat();
    activeRoomId = null;
    activePeerId = null;
    setPeerInfo('Selecione um utilizador', 'pending');
    clearChat();
  }
  setRoomContext(roomsById, unreadByRoom);
  renderPendingRequests(roomsById, users, socketGetMyUser()?.id);
}

/* --- UI handlers --- */

window.onUserSelect = function (userId, name) {
  activePeerId = userId;
  activeRoomId = null;
  openChat();
  setPeerInfo(name, 'pending');
  clearChat();
  hideRequest();
  hideEmptyChat();
  setInputEnabled(true);
  renderUsers(users, socketGetMyUser()?.id, activePeerId, blockedLocally);

  // Request history if room exists
  const room = [...roomsById.values()].find(
    (r) => r.participants.includes(socketGetMyUser()?.id) && r.participants.includes(userId)
  );
  if (room) {
    activeRoomId = room.id;
    unreadByRoom.set(room.id, 0);
    setPeerInfo(name, room.status);
    renderMessages(room.messages, socketGetMyUser()?.id);
    setMessageCounter(room.messages.length);
    setInputEnabled(room.status === 'active');
  }
  setRoomContext(roomsById, unreadByRoom);
  renderUsers(users, socketGetMyUser()?.id, activePeerId, blockedLocally);
};

window.onActivePeerBlock = async function () {
  if (!activePeerId) {
    showToast('Seleciona um utilizador primeiro.', 'error');
    return;
  }
  if (!(await showConfirm('Deseja bloquear este utilizador?'))) return;
  blockedLocally.add(activePeerId);
  socketBlockUser(activePeerId, activeRoomId);
  closeChat();
  activeRoomId = null;
  activePeerId = null;
  setPeerInfo('Selecione um utilizador', 'pending');
  clearChat();
  renderUsers(users, socketGetMyUser()?.id, activePeerId, blockedLocally);
};

window.onUserUnblock = async function (userId, name) {
  if (!(await showConfirm(`Deseja desbloquear ${name}?`))) return;
  blockedLocally.delete(userId);
  socketUnblockUser(userId);
  setRoomContext(roomsById, unreadByRoom);
  renderUsers(users, socketGetMyUser()?.id, activePeerId, blockedLocally);
  showToast(`${name} foi desbloqueado.`);
};

window.onActivePeerDelete = async function () {
  if (!activeRoomId) {
    showToast('Nenhuma conversa selecionada.', 'error');
    return;
  }
  const unreadCount = unreadByRoom.get(activeRoomId) || 0;
  const message = unreadCount > 0
    ? 'Esta conversa tem mensagens não lidas. Tem a certeza que deseja eliminá-la?'
    : 'Eliminar esta conversa?';
  if (!(await showConfirm(message))) return;
  socketDeleteRoom(activeRoomId);
  closeChat();
  activeRoomId = null;
  activePeerId = null;
  setPeerInfo('Selecione um utilizador', 'pending');
  clearChat();
};

window.onLeaveSession = async function () {
  if (!(await showConfirm('Sair da sessão? Todas as suas salas serão eliminadas.'))) return;
  socketLeaveSession();
  clearStoredSession();
  showLogin();
  // Reset state
  socketGetMyUser && (activeRoomId = null);
  activeRoomId = null;
  activePeerId = null;
  users = [];
  roomsById.clear();
  blockedLocally.clear();
  setMyInfo('Tu');
  clearChat();
  renderUsers([], null, null, new Set());
};

/* --- Initialize --- */

onSendMessage((text) => {
  if (!activePeerId) return;
  socketSendMessage(activePeerId, text);
});

onBlock(() => {
  // Handled by window.onActivePeerBlock
});

onDelete(() => {
  // Handled by window.onActivePeerDelete
});

onLeave(() => {
  // Handled by window.onLeaveSession
});

onRequestAccept(() => {
  if (!activeRoomId) return;
  socketAcceptRoom(activeRoomId);
  hideRequest();
  setInputEnabled(true);
});

onRequestBlock(() => {
  if (!activePeerId) return;
  blockedLocally.add(activePeerId);
  socketBlockUser(activePeerId, activeRoomId);
  hideRequest();
  closeChat();
  activeRoomId = null;
  activePeerId = null;
  renderUsers(users, socketGetMyUser()?.id, activePeerId, blockedLocally);
});

onAcceptPending((userId, name, roomId) => {
  activeRoomId = roomId;
  activePeerId = userId;
  unreadByRoom.set(roomId, 0);
  socketAcceptRoom(roomId);
  hideRequest();
  openChat();
  setPeerInfo(name, 'pending');
  setInputEnabled(true);
  setRoomContext(roomsById, unreadByRoom);
  renderUsers(users, socketGetMyUser()?.id, activePeerId, blockedLocally);
});

// Login button: join session
els.loginBtn.addEventListener('click', () => {
  const name = els.nameInput.value.trim();
  if (!name || name.length < 1 || name.length > 32) {
    showToast('Escreve um nome entre 1 e 32 caracteres.', 'error');
    return;
  }
  socketJoin(name, getStoredSession().reconnectToken);
});

// Start socket with callbacks
try {
  socketInit({
    onConnect,
    onDisconnect,
    onSessionReady,
    onError,
    onUsersSync,
    onRoomRequest,
    onRoomUpdate,
    onRoomDeleted,
  });
} catch (err) {
  console.error('Failed to initialize socket:', err);
  showToast('Erro ao inicializar o chat: ' + err.message, 'error');
}
