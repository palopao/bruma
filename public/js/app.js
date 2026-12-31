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
  reconnect as socketReconnect,
  getMyUser as socketGetMyUser,
  getStoredSession,
  clearStoredSession,
} from './socket-client.js';

import {
  els,
  showLogin,
  hideLogin,
  showApp,
  showSettings,
  hideSettings,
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

async function onConnect() {
  const stored = getStoredSession();
  // Session restore is handled inside socket-client on connect
  await socketRequestUsers();
}

function onDisconnect() {
  showToast('Ligação perdida. A tentar reconectar…');
}

async function onSessionReady({ userId, name }) {
  setMyInfo(name);
  hideLogin();
  showApp();
  await socketRequestUsers();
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
  setRoomContext(roomsById, unreadByRoom);
  renderUsers(users, socketGetMyUser()?.id, activePeerId, blockedLocally);
}

function onRoomUpdate({ roomId, status, participants, messages }) {
  const me = socketGetMyUser()?.id;
  const latestMessage = messages && messages.length ? messages[messages.length - 1] : null;
  const existingRoom = roomsById.get(roomId);
  const initiatorId = existingRoom?.initiatorId
    || (status === 'pending' && latestMessage ? latestMessage.senderId : undefined);
  roomsById.set(roomId, {
    id: roomId,
    participants,
    messages,
    status,
    initiatorId,
  });

  const peerId = participants ? participants.find((p) => p !== me) : null;

  // Incoming pending request (someone else started the chat): do not open or redirect.
  // Just register the room and let the "Aceitar" button appear in the people list.
  const isIncomingPending = status === 'pending' && initiatorId && initiatorId !== me;
  const userSelectedThisPeer = !!peerId && activePeerId === peerId;
  if (isIncomingPending && !userSelectedThisPeer) {
    if (latestMessage && latestMessage.senderId !== me) {
      unreadByRoom.set(roomId, (unreadByRoom.get(roomId) || 0) + 1);
    }
    setRoomContext(roomsById, unreadByRoom);
    renderUsers(users, me, activePeerId, blockedLocally);
    return;
  }

  openChat();
  if (latestMessage && latestMessage.senderId !== me) {
    if (activeRoomId !== roomId) {
      unreadByRoom.set(roomId, (unreadByRoom.get(roomId) || 0) + 1);
    } else {
      unreadByRoom.set(roomId, 0);
    }
  }
  activeRoomId = roomId;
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
    || (latestMessage && latestMessage.senderId === me);
  setInputEnabled(canSend);
  renderMessages(messages, me);
  setRoomContext(roomsById, unreadByRoom);
  renderUsers(users, me, activePeerId, blockedLocally);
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
  await socketBlockUser(activePeerId, activeRoomId);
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
  await socketUnblockUser(userId);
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
  await socketDeleteRoom(activeRoomId);
  closeChat();
  activeRoomId = null;
  activePeerId = null;
  setPeerInfo('Selecione um utilizador', 'pending');
  clearChat();
};

window.onLeaveSession = async function () {
  if (!(await showConfirm('Sair da sessão? Todas as suas salas serão eliminadas.'))) return;
  await socketLeaveSession();
  clearStoredSession();
  hideSettings();
  showLogin();
  // Reset state
  activeRoomId = null;
  activePeerId = null;
  users = [];
  roomsById.clear();
  blockedLocally.clear();
  unreadByRoom.clear();
  setMyInfo('Tu');
  clearChat();
  renderUsers([], null, null, new Set());
  socketReconnect();
};

/* --- Initialize --- */

onSendMessage(async (text) => {
  if (!activePeerId) return;
  await socketSendMessage(activePeerId, text);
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

onRequestAccept(async () => {
  if (!activeRoomId) return;
  await socketAcceptRoom(activeRoomId);
  hideRequest();
  setInputEnabled(true);
});

onRequestBlock(async () => {
  if (!activePeerId) return;
  blockedLocally.add(activePeerId);
  await socketBlockUser(activePeerId, activeRoomId);
  hideRequest();
  closeChat();
  activeRoomId = null;
  activePeerId = null;
  renderUsers(users, socketGetMyUser()?.id, activePeerId, blockedLocally);
});

onAcceptPending(async (userId, name, roomId) => {
  activeRoomId = roomId;
  activePeerId = userId;
  unreadByRoom.set(roomId, 0);
  await socketAcceptRoom(roomId);
  hideRequest();
  openChat();
  setPeerInfo(name, 'pending');
  setInputEnabled(true);
  setRoomContext(roomsById, unreadByRoom);
  renderUsers(users, socketGetMyUser()?.id, activePeerId, blockedLocally);
});

// Login button: join session
els.loginBtn.addEventListener('click', async () => {
  const name = els.nameInput.value.trim();
  if (!name || name.length < 1 || name.length > 32) {
    showToast('Escreve um nome entre 1 e 32 caracteres.', 'error');
    return;
  }
  await socketJoin(name, getStoredSession().reconnectToken);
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

// Mobile: botão de voltar fecha o chat e retorna ao ecrã de utilizadores
const mobileBackBtn = document.getElementById('mobile-back');
if (mobileBackBtn) {
  mobileBackBtn.addEventListener('click', () => {
    closeChat();
  });
}

// Settings screen
const settingsBtn = document.getElementById('settings-btn');
if (settingsBtn) {
  settingsBtn.addEventListener('click', () => {
    showSettings();
  });
}
const settingsBackBtn = document.getElementById('settings-back');
if (settingsBackBtn) {
  settingsBackBtn.addEventListener('click', () => {
    hideSettings();
  });
}
const settingsLeaveBtn = document.getElementById('settings-leave');
if (settingsLeaveBtn) {
  settingsLeaveBtn.addEventListener('click', () => {
    if (typeof window.onLeaveSession === 'function') window.onLeaveSession();
  });
}
const settingsSaveNameBtn = document.getElementById('settings-save-name');
const settingsNameInput = document.getElementById('settings-name');
async function changeName() {
  const newName = settingsNameInput ? settingsNameInput.value.trim() : '';
  if (!newName || newName.length < 1 || newName.length > 32) {
    showToast('Escreve um nome entre 1 e 32 caracteres.', 'error');
    return;
  }
  // Leave and rejoin with new name (socket stays open)
  await socketLeaveSession();
  clearStoredSession();
  // Reset client state (rooms, users, etc.)
  activeRoomId = null;
  activePeerId = null;
  users = [];
  roomsById.clear();
  blockedLocally.clear();
  unreadByRoom.clear();
  clearChat();
  renderUsers([], null, null, new Set());
  await socketJoin(newName, null);
  if (settingsNameInput) settingsNameInput.value = '';
  showToast('Nome alterado com sucesso.');
}
if (settingsSaveNameBtn) {
  settingsSaveNameBtn.addEventListener('click', changeName);
}
if (settingsNameInput) {
  settingsNameInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') changeName();
  });
}

// Column resizing (desktop)
function initColumnResize() {
  const resizers = document.querySelectorAll('.col-resizer');
  resizers.forEach((resizer) => {
    resizer.addEventListener('mousedown', (e) => {
      e.preventDefault();
      const colName = resizer.dataset.col;
      const col = colName === 'sidebar' ? document.getElementById('sidebar') : document.getElementById('settings-screen');
      if (!col) return;
      resizer.classList.add('dragging');
      const startX = e.clientX;
      const startWidth = col.getBoundingClientRect().width;
      const minW = colName === 'sidebar' ? 225 : 300;
      const maxW = colName === 'sidebar' ? 500 : 500;

      const onMove = (ev) => {
        const newWidth = Math.min(maxW, Math.max(minW, startWidth + (ev.clientX - startX)));
        col.style.width = newWidth + 'px';
        col.style.flexBasis = newWidth + 'px';
      };
      const onUp = () => {
        resizer.classList.remove('dragging');
        document.removeEventListener('mousemove', onMove);
        document.removeEventListener('mouseup', onUp);
        // Persist
        try {
          localStorage.setItem('bruma_' + colName + '_width', col.style.width);
        } catch (e) {}
      };
      document.addEventListener('mousemove', onMove);
      document.addEventListener('mouseup', onUp);
    });
  });

  // Restore saved widths (desktop only)
  if (window.innerWidth > 680) {
    try {
      const sw = localStorage.getItem('bruma_sidebar_width');
      if (sw) {
        const sidebar = document.getElementById('sidebar');
        if (sidebar) { sidebar.style.width = sw; sidebar.style.flexBasis = sw; }
      }
      const setw = localStorage.getItem('bruma_settings_width');
      if (setw) {
        const settings = document.getElementById('settings-screen');
        if (settings) { settings.style.width = setw; settings.style.flexBasis = setw; }
      }
    } catch (e) {}
  }
}

initColumnResize();
