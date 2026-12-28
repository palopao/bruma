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
  deleteRoom as socketDeleteRoom,
  leaveSession as socketLeaveSession,
  disconnect as socketDisconnect,
  getMyUser as socketGetMyUser,
  getStoredSession,
  clearStoredSession,
} from './socket-client.js';

import {
  showLogin,
  hideLogin,
  showApp,
  setMyInfo,
  clearMyInfo,
  renderUsers,
  openChat,
  closeChat,
  setPeerInfo,
  clearChat,
  setInputEnabled,
  renderMessages,
  setMessageCounter,
  onSendMessage,
  onBlock,
  onDelete,
  onLeave,
  MAX_MESSAGES,
  escapeHtml,
} from './ui.js';

// --- Application state ---
let activeRoomId = null;
let activePeerId = null;
let users = [];
const roomsById = new Map(); // roomId -> { id, participants, messages, status }
const blockedLocally = new Set(); // userIds blocked by me (this session)

/* --- Socket callbacks --- */

function onConnect() {
  const stored = getStoredSession();
  // Session restore is handled inside socket-client on connect
}

function onDisconnect() {
  // UI remains; reconnection will attempt to restore
}

function onSessionReady({ userId, name }) {
  setMyInfo(name, userId);
  hideLogin();
  showApp();
  socketRequestUsers();
}

function onError({ code, message }) {
  alert(message || code);
}

function onUsersSync(userList) {
  users = userList;
  renderUsers(users, socketGetMyUser()?.id, activePeerId, blockedLocally);
}

function onRoomRequest({ roomId, fromUser, previewMessage }) {
  const accepted = confirm(`${fromUser.name} wants to start a chat. Accept?`);
  if (accepted) {
    socketAcceptRoom(roomId);
  }
  activeRoomId = roomId;
  activePeerId = fromUser.id;
  openChat();
  setPeerInfo(fromUser.name, 'pending');
  clearChat();
  renderUsers(users, socketGetMyUser()?.id, activePeerId, blockedLocally);
}

function onRoomUpdate({ roomId, status, participants, messages }) {
  roomsById.set(roomId, { id: roomId, participants, messages, status });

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
  renderMessages(messages, socketGetMyUser()?.id);
  renderUsers(users, socketGetMyUser()?.id, activePeerId, blockedLocally);
}

function onRoomDeleted({ roomId, reason }) {
  roomsById.delete(roomId);
  if (activeRoomId === roomId) {
    alert('Conversation deleted');
    closeChat();
    activeRoomId = null;
    activePeerId = null;
    setPeerInfo('Select a user', 'pending');
    clearChat();
  }
}

/* --- UI handlers --- */

window.onUserSelect = function (userId, name) {
  activePeerId = userId;
  activeRoomId = null;
  openChat();
  setPeerInfo(name, 'pending');
  clearChat();
  setInputEnabled(true);
  renderUsers(users, socketGetMyUser()?.id, activePeerId, blockedLocally);

  // Request history if room exists
  const room = [...roomsById.values()].find(
    (r) => r.participants.includes(socketGetMyUser()?.id) && r.participants.includes(userId)
  );
  if (room) {
    activeRoomId = room.id;
    setPeerInfo(name, room.status);
    renderMessages(room.messages, socketGetMyUser()?.id);
    setMessageCounter(room.messages.length);
  }
};

window.onActivePeerBlock = function () {
  if (!activePeerId) return;
  if (!confirm('Block this user?')) return;
  blockedLocally.add(activePeerId);
  socketBlockUser(activePeerId, activeRoomId);
  closeChat();
  activeRoomId = null;
  activePeerId = null;
  setPeerInfo('Select a user', 'pending');
  clearChat();
  renderUsers(users, socketGetMyUser()?.id, activePeerId, blockedLocally);
};

window.onActivePeerDelete = function () {
  if (!activeRoomId) return;
  if (!confirm('Delete this conversation?')) return;
  socketDeleteRoom(activeRoomId);
  closeChat();
  activeRoomId = null;
  activePeerId = null;
  setPeerInfo('Select a user', 'pending');
  clearChat();
};

window.onLeaveSession = function () {
  if (!confirm('Leave session? All your rooms will be deleted.')) return;
  socketLeaveSession();
  clearStoredSession();
  showLogin();
  hideApp();
  // Reset state
  socketGetMyUser && (activeRoomId = null);
  activeRoomId = null;
  activePeerId = null;
  users = [];
  roomsById.clear();
  blockedLocally.clear();
  setMyInfo('You', '—');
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

// Start socket with callbacks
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
