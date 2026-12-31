/**
 * UI module for Bruma chat.
 * Handles all DOM manipulation and rendering.
 */

import { decryptMessage } from './socket-client.js';

const MAX_MESSAGES = 10;

const els = {
  loginScreen: document.getElementById('login-screen'),
  app: document.getElementById('app'),
  nameInput: document.getElementById('name'),
  loginBtn: document.getElementById('login-btn'),
  nameCounter: document.getElementById('name-counter'),
  usersList: document.getElementById('users-list'),
  pendingList: document.getElementById('pending-list'),
  searchInput: document.getElementById('search'),
  activeOnlyFilter: document.getElementById('active-only'),
  blockedOnlyFilter: document.getElementById('blocked-only'),
  pendingBadge: document.getElementById('pending-badge'),
  chatArea: document.getElementById('chat-area'),
  peerName: document.getElementById('peer-name'),
  peerStatus: document.getElementById('peer-status'),
  peerAvatar: document.getElementById('peer-avatar'),
  emptyChat: document.getElementById('empty-chat'),
  requestCard: document.getElementById('request-card'),
  requestName: document.getElementById('request-name'),
  requestPreview: document.getElementById('request-preview'),
  requestAccept: document.getElementById('request-accept'),
  requestBlock: document.getElementById('request-block'),
  btnBlock: document.getElementById('btn-block'),
  btnDelete: document.getElementById('btn-delete'),
  msgCounter: document.getElementById('msg-counter'),
  messagesEl: document.getElementById('messages'),
  msgForm: document.getElementById('msg-form'),
  msgInput: document.getElementById('msg-input'),
  sendBtn: document.getElementById('send-btn'),
  meName: document.getElementById('me-name'),
  btnLeave: document.getElementById('btn-leave'),
  settingsScreen: document.getElementById('settings-screen'),
  settingsBack: document.getElementById('settings-back'),
  settingsName: document.getElementById('settings-name'),
  settingsSaveName: document.getElementById('settings-save-name'),
  settingsLeave: document.getElementById('settings-leave'),
  settingsAvatar: document.getElementById('settings-avatar'),
  settingsNameDisplay: document.getElementById('settings-name-display'),
  toastRegion: document.getElementById('toast-region'),
};

let currentUsers = [];
let currentMyUserId = null;
let currentActivePeerId = null;
let currentBlockedLocally = new Set();
let currentRooms = new Map();
let currentUnread = new Map();

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

function formatTime(ts) {
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function showLogin() {
  els.loginScreen.classList.remove('hidden');
  els.app.classList.add('hidden');
}

function hideLogin() {
  els.loginScreen.classList.add('hidden');
}

function showApp() {
  els.app.classList.remove('hidden');
}

function showSettings() {
  if (els.settingsScreen) els.settingsScreen.classList.remove('hidden');
}

function hideSettings() {
  if (els.settingsScreen) els.settingsScreen.classList.add('hidden');
}

function setMyInfo(name) {
  els.meName.textContent = name;
  if (els.settingsAvatar) els.settingsAvatar.textContent = name.trim().charAt(0).toUpperCase() || 'B';
  if (els.settingsNameDisplay) els.settingsNameDisplay.textContent = name;
}

function clearMyInfo() {
  els.meName.textContent = 'Tu';
}

function setRoomContext(rooms, unreadByRoom) {
  currentRooms = rooms;
  currentUnread = unreadByRoom;
}

function renderUsers(users, myUserId, activePeerId, blockedLocally, searchQuery = '') {
  currentUsers = users;
  currentMyUserId = myUserId;
  currentActivePeerId = activePeerId;
  currentBlockedLocally = blockedLocally;

  const q = searchQuery.toLowerCase();
  els.usersList.innerHTML = '';
  let visible = 0;

  const orderedUsers = [...users].sort((a, b) => {
    const roomA = [...currentRooms.values()].find((room) =>
      room.participants.includes(myUserId) && room.participants.includes(a.id)
    );
    const roomB = [...currentRooms.values()].find((room) =>
      room.participants.includes(myUserId) && room.participants.includes(b.id)
    );
    const unreadA = roomA ? (currentUnread.get(roomA.id) || 0) : 0;
    const unreadB = roomB ? (currentUnread.get(roomB.id) || 0) : 0;
    if (unreadA !== unreadB) return unreadB - unreadA;
    return a.name.localeCompare(b.name);
  });

  orderedUsers.forEach((user) => {
    if (user.id === myUserId) return;
    const isBlocked = blockedLocally.has(user.id);
    if (els.blockedOnlyFilter.checked) {
      if (!isBlocked) return;
    } else if (isBlocked) {
      return;
    }
    if (q && !user.name.toLowerCase().includes(q)) return;

    const room = [...currentRooms.values()].find((candidate) =>
      candidate.participants.includes(myUserId)
      && candidate.participants.includes(user.id)
    );
    if (els.activeOnlyFilter.checked && room?.status !== 'active') return;

    const el = document.createElement('div');
    el.className = `user-item ${user.id === activePeerId ? 'active' : ''}`;
    const initial = user.name.trim().charAt(0).toUpperCase() || 'B';
    const unread = room ? (currentUnread.get(room.id) || 0) : 0;
    const pending = room?.status === 'pending';
    const canAccept = pending
      && room.initiatorId
      && room.initiatorId !== myUserId;
    const statusMarkup = unread
      ? `<span class="unread-badge">${unread}</span>`
      : '';
    const blockedMarkup = isBlocked
      ? '<button type="button" class="blocked-toggle" title="Desbloquear utilizador" aria-label="Desbloquear utilizador">🔒</button>'
      : '';
    const acceptMarkup = canAccept
      ? '<button type="button" class="accept-btn" title="Aceitar pedido" aria-label="Aceitar pedido">Aceitar</button>'
      : '';
    el.innerHTML = `
      <span class="user-avatar">${escapeHtml(initial)}</span>
      <span class="name">${escapeHtml(user.name)}</span>
      ${statusMarkup}
      ${acceptMarkup}
      ${blockedMarkup}
    `;
    el.onclick = () => {
      if (typeof window.onUserSelect === 'function') {
        window.onUserSelect(user.id, user.name);
      }
    };
    const acceptBtn = el.querySelector('.accept-btn');
    if (acceptBtn) {
      acceptBtn.onclick = (event) => {
        event.stopPropagation();
        if (typeof window.onAcceptPending === 'function') {
          window.onAcceptPending(user.id, user.name, room.id);
        }
      };
    }
    const blockedToggle = el.querySelector('.blocked-toggle');
    if (blockedToggle) {
      blockedToggle.onclick = (event) => {
        event.stopPropagation();
        if (typeof window.onUserUnblock === 'function') {
          window.onUserUnblock(user.id, user.name);
        }
      };
    }
    els.usersList.appendChild(el);
    visible++;
  });

  els.pendingBadge.textContent = visible;
  if (!visible) {
    els.usersList.innerHTML = '<div class="empty-users">Ninguém encontrado</div>';
  }
}

function renderPendingRequests(rooms, users, myUserId) {
  if (!els.pendingList) return;
  els.pendingList.innerHTML = '';
  const pendingRooms = [...rooms.values()].filter((room) =>
    room.status === 'pending' && room.participants.includes(myUserId)
  );

  pendingRooms.forEach((room) => {
    const peerId = room.participants.find((id) => id !== myUserId);
    const peer = users.find((user) => user.id === peerId);
    if (!peer) return;
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'pending-item';
    item.innerHTML = `<strong>${escapeHtml(peer.name)}</strong><span>Pedido</span>`;
    item.onclick = () => {
      if (typeof window.onUserSelect === 'function') {
        window.onUserSelect(peer.id, peer.name);
      }
    };
    els.pendingList.appendChild(item);
  });
}

function openChat() {
  els.chatArea.classList.remove('hidden');
  els.app.classList.add('mobile-chat-active');
}

function closeChat() {
  els.chatArea.classList.add('hidden');
  els.app.classList.remove('mobile-chat-active');
  hideRequest();
  showEmptyChat();
}

function setPeerInfo(name, status) {
  els.peerName.textContent = name;
  els.peerStatus.textContent = status === 'active' ? 'Online agora' : 'Pedido pendente';
  els.peerStatus.className = `status ${status}`;
  els.peerAvatar.textContent = name.trim().charAt(0).toUpperCase() || 'B';
}

function clearChat() {
  els.messagesEl.innerHTML = '';
  els.msgCounter.textContent = `0 / ${MAX_MESSAGES} mensagens`;
}

function setInputEnabled(enabled) {
  els.msgInput.disabled = !enabled;
  els.sendBtn.disabled = !enabled;
  if (enabled) els.msgInput.focus();
}

async function renderMessages(messages, myUserId) {
  els.messagesEl.innerHTML = '';
  for (const message of (messages || [])) {
    const el = document.createElement('div');
    el.className = `msg ${message.senderId === myUserId ? 'own' : 'received'}`;
    let text = message.text;
    try {
      text = await decryptMessage(message.text);
    } catch (e) {
      text = '[mensagem]';
    }
    el.innerHTML = `${escapeHtml(text)}<span class="meta">${formatTime(message.ts)}</span>`;
    els.messagesEl.appendChild(el);
  }
  requestAnimationFrame(() => {
    els.messagesEl.scrollTop = els.messagesEl.scrollHeight;
  });
}

function setMessageCounter(count) {
  els.msgCounter.textContent = `${count} / ${MAX_MESSAGES} mensagens`;
  els.msgCounter.style.display = 'flex';
}

function showEmptyChat() {
  els.emptyChat.style.display = 'flex';
  els.messagesEl.style.display = 'none';
  els.msgCounter.style.display = 'none';
}

function hideEmptyChat() {
  els.emptyChat.style.display = 'none';
  els.messagesEl.style.display = 'flex';
}

function showRequest(name, preview) {
  els.requestName.textContent = `${name} quer conversar`;
  els.requestPreview.textContent = preview || '';
  els.requestCard.classList.remove('hidden');
  hideEmptyChat();
}

function hideRequest() {
  els.requestCard.classList.add('hidden');
}

function showToast(message, kind = 'info') {
  const toast = document.createElement('div');
  toast.className = `toast ${kind}`;
  toast.textContent = message;
  els.toastRegion.appendChild(toast);
  setTimeout(() => toast.remove(), 4200);
}

let _confirmResolve = null;

function showConfirm(message) {
  return new Promise((resolve) => {
    const dialog = document.getElementById('confirm-dialog');
    const msgEl = document.getElementById('confirm-message');
    const okBtn = document.getElementById('confirm-ok');
    const cancelBtn = document.getElementById('confirm-cancel');
    const backdrop = dialog.querySelector('.confirm-backdrop');

    msgEl.textContent = message;
    dialog.classList.remove('hidden');

    const onKey = (event) => {
      if (event.key === 'Escape' && _confirmResolve) _confirmResolve(false);
    };
    dialog.addEventListener('keydown', onKey);

    const cleanup = () => {
      dialog.classList.add('hidden');
      dialog.removeEventListener('keydown', onKey);
      okBtn.onclick = null;
      cancelBtn.onclick = null;
      backdrop.onclick = null;
      _confirmResolve = null;
    };

    _confirmResolve = (value) => { cleanup(); resolve(value); };

    okBtn.onclick = () => _confirmResolve(true);
    cancelBtn.onclick = () => _confirmResolve(false);
    backdrop.onclick = () => _confirmResolve(false);
  });
}

function onSendMessage(handler) {
  els.msgForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const text = els.msgInput.value.trim();
    if (!text) return;
    handler(text);
    els.msgInput.value = '';
  });
}

function onBlock(handler) {
  els.btnBlock.addEventListener('click', () => {
    if (typeof window.onActivePeerBlock === 'function') {
      window.onActivePeerBlock();
    }
  });
}

function onDelete(handler) {
  els.btnDelete.addEventListener('click', () => {
    if (typeof window.onActivePeerDelete === 'function') {
      window.onActivePeerDelete();
    }
  });
}

function onLeave(handler) {
  const leave = () => {
    if (typeof window.onLeaveSession === 'function') {
      window.onLeaveSession();
    }
  };
  if (els.settingsLeave) els.settingsLeave.addEventListener('click', leave);
  if (els.btnLeave) els.btnLeave.addEventListener('click', leave);
}

function onRequestAccept(handler) {
  els.requestAccept.addEventListener('click', handler);
}

function onRequestBlock(handler) {
  els.requestBlock.addEventListener('click', handler);
}

function onAcceptPending(handler) {
  window.onAcceptPending = (userId, name, roomId) => {
    handler(userId, name, roomId);
  };
}

els.nameInput.addEventListener('input', () => {
  els.nameCounter.textContent = `${els.nameInput.value.length}/32`;
});
els.nameInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') els.loginBtn.click();
});
els.searchInput.addEventListener('input', () => {
  renderUsers(currentUsers, currentMyUserId, currentActivePeerId, currentBlockedLocally, els.searchInput.value);
});
els.activeOnlyFilter.addEventListener('change', () => {
  renderUsers(currentUsers, currentMyUserId, currentActivePeerId, currentBlockedLocally, els.searchInput.value);
});
els.blockedOnlyFilter.addEventListener('change', () => {
  renderUsers(currentUsers, currentMyUserId, currentActivePeerId, currentBlockedLocally, els.searchInput.value);
});

export {
  els,
  escapeHtml,
  formatTime,
  showLogin,
  hideLogin,
  showApp,
  showSettings,
  hideSettings,
  setMyInfo,
  clearMyInfo,
  setRoomContext,
  renderUsers,
  renderPendingRequests,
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
};
