/**
 * UI module for Bruma chat.
 * Handles all DOM manipulation and rendering.
 */

const MAX_MESSAGES = 10;

// DOM elements
const els = {
  loginScreen: document.getElementById('login-screen'),
  app: document.getElementById('app'),
  nameInput: document.getElementById('name'),
  loginBtn: document.getElementById('login-btn'),
  usersList: document.getElementById('users-list'),
  searchInput: document.getElementById('search'),
  pendingBadge: document.getElementById('pending-badge'),
  chatArea: document.getElementById('chat-area'),
  peerName: document.getElementById('peer-name'),
  peerStatus: document.getElementById('peer-status'),
  btnBlock: document.getElementById('btn-block'),
  btnDelete: document.getElementById('btn-delete'),
  msgCounter: document.getElementById('msg-counter'),
  messagesEl: document.getElementById('messages'),
  msgForm: document.getElementById('msg-form'),
  msgInput: document.getElementById('msg-input'),
  sendBtn: document.getElementById('send-btn'),
  meName: document.getElementById('me-name'),
  meId: document.getElementById('me-id'),
  btnLeave: document.getElementById('btn-leave'),
};

/**
 * Escape HTML to prevent XSS.
 */
function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

/**
 * Format a timestamp to HH:MM.
 */
function formatTime(ts) {
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

/* --- Login screen --- */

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

/* --- Session info --- */

function setMyInfo(name, id) {
  els.meName.textContent = name;
  els.meId.textContent = id;
}

function clearMyInfo() {
  els.meName.textContent = 'You';
  els.meId.textContent = '—';
}

/* --- Users list --- */

function renderUsers(users, myUserId, activePeerId, blockedLocally, searchQuery = '') {
  const q = searchQuery.toLowerCase();
  els.usersList.innerHTML = '';
  let visible = 0;

  users.forEach((u) => {
    if (u.id === myUserId) return;
    if (blockedLocally.has(u.id)) return;
    if (q && !u.name.toLowerCase().includes(q)) return;

    const el = document.createElement('div');
    el.className = `user-item ${u.id === activePeerId ? 'active' : ''}`;
    el.innerHTML = `<span class="name">${escapeHtml(u.name)}</span>`;
    el.onclick = () => {
      if (typeof window.onUserSelect === 'function') {
        window.onUserSelect(u.id, u.name);
      }
    };
    els.usersList.appendChild(el);
    visible++;
  });

  els.pendingBadge.textContent = visible;
}

/* --- Chat area --- */

function openChat() {
  els.chatArea.classList.remove('hidden');
}

function closeChat() {
  els.chatArea.classList.add('hidden');
}

function setPeerInfo(name, status) {
  els.peerName.textContent = name;
  els.peerStatus.textContent = status;
  els.peerStatus.className = `status ${status}`;
}

function clearChat() {
  els.messagesEl.innerHTML = '';
  els.msgCounter.textContent = `0 / ${MAX_MESSAGES} messages`;
}

function setInputEnabled(enabled) {
  els.msgInput.disabled = !enabled;
  els.sendBtn.disabled = !enabled;
  if (enabled) els.msgInput.focus();
}

/* --- Messages --- */

function renderMessages(messages, myUserId) {
  els.messagesEl.innerHTML = '';
  [...messages].reverse().forEach((m) => {
    const el = document.createElement('div');
    el.className = `msg ${m.senderId === myUserId ? 'own' : 'received'}`;
    const time = formatTime(m.ts);
    el.innerHTML = `${escapeHtml(m.text)}<span class="meta">${time}</span>`;
    els.messagesEl.appendChild(el);
  });
  els.messagesEl.scrollTop = els.messagesEl.scrollHeight;
}

function setMessageCounter(count) {
  els.msgCounter.textContent = `${count} / ${MAX_MESSAGES} messages`;
}

/* --- Actions --- */

function onSendMessage(handler) {
  els.msgForm.addEventListener('submit', (e) => {
    e.preventDefault();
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
  els.btnLeave.addEventListener('click', () => {
    if (typeof window.onLeaveSession === 'function') {
      window.onLeaveSession();
    }
  });
}

export {
  els,
  escapeHtml,
  formatTime,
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
};
