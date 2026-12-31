/**
 * Socket client module for Bruma chat.
 * Handles WebSocket connection and all socket.io events.
 *
 * Uses the global `io` provided by /socket.io/socket.io.js
 * (loaded via <script> tag in index.html), since browsers
 * cannot resolve bare specifiers like 'socket.io-client' in ESM.
 */

const SOCKET_EVENTS = {
  SESSION_READY: 'session:ready',
  USERS_SYNC: 'users:sync',
  ROOM_REQUEST: 'room:request',
  ROOM_UPDATE: 'room:update',
  ROOM_DELETED: 'room:deleted',
  ERROR: 'error:event',
  CONNECT: 'connect',
  DISCONNECT: 'disconnect',
};

let socket = null;
let callbacks = {};
let myUser = null;
let hmacKey = null;
let storedSession = null;
let users = [];
let myPrivateKey = null;
let myPublicKeyJwk = null;
const ownKeyCache = new Map();

const storage = {
  get(key) {
    try { return localStorage.getItem(key); } catch (e) { return null; }
  },
  set(key, value) {
    try { localStorage.setItem(key, value); } catch (e) {}
  },
  remove(key) {
    try { localStorage.removeItem(key); } catch (e) {}
  },
};

function init(cb) {
  callbacks = cb || {};

  socket = io({
    reconnection: true,
    reconnectionAttempts: 5,
    reconnectionDelay: 1000,
    transports: ['websocket', 'polling'],
  });

  socket.on(SOCKET_EVENTS.CONNECT, () => {
    if (callbacks.onConnect) callbacks.onConnect();
    // Attempt to restore session if we have stored credentials
    const sess = getStoredSession();
    if (sess.reconnectToken && sess.name && !myUser) {
      join(sess.name, sess.reconnectToken);
    }
  });

  socket.on(SOCKET_EVENTS.DISCONNECT, () => {
    if (callbacks.onDisconnect) callbacks.onDisconnect();
  });

  socket.on(SOCKET_EVENTS.SESSION_READY, ({ userId, name, reconnectToken, hmacKey: hk }) => {
    myUser = { id: userId, name };
    hmacKey = hk;
    storage.set('bruma_name', name);
    if (reconnectToken) storage.set('bruma_reconnectToken', reconnectToken);
    if (hmacKey) storage.set('bruma_hmacKey', hmacKey);
    if (callbacks.onSessionReady) callbacks.onSessionReady({ userId, name });
  });

  socket.on(SOCKET_EVENTS.USERS_SYNC, ({ users: userList }) => {
    users = userList || [];
    if (callbacks.onUsersSync) callbacks.onUsersSync(userList);
  });

  socket.on(SOCKET_EVENTS.ROOM_REQUEST, ({ roomId, fromUser, previewMessage }) => {
    if (callbacks.onRoomRequest) callbacks.onRoomRequest({ roomId, fromUser, previewMessage });
  });

  socket.on(SOCKET_EVENTS.ROOM_UPDATE, ({ roomId, status, participants, messages }) => {
    if (callbacks.onRoomUpdate) callbacks.onRoomUpdate({ roomId, status, participants, messages });
  });

  socket.on(SOCKET_EVENTS.ROOM_DELETED, ({ roomId, reason }) => {
    if (callbacks.onRoomDeleted) callbacks.onRoomDeleted({ roomId, reason });
  });

// Códigos binários para mensagens de sistema (1 byte cada)
const ERROR_CODES_MAP = {
  1: 'O nome deve ter entre 1 e 32 caracteres.',
  2: 'Esse nome já está a ser usado.',
  3: 'Entre numa sessão primeiro.',
  4: 'Demasiadas mensagens. Aguarde um pouco.',
  5: 'Não pode enviar mensagem a este utilizador.',
  6: 'Utilizador não encontrado.',
  7: 'Sala não encontrada.',
  8: 'Não está nesta sala.',
  9: 'Erro inesperado.',
};
  socket.on(SOCKET_EVENTS.ERROR, ({ code, codeNum, message }) => {
    // Usar código numérico para exibir mensagem localizada se disponível
    const localizedMessage = codeNum !== undefined ? ERROR_CODES_MAP[codeNum] : message;
    if (callbacks.onError) callbacks.onError({ code, codeNum, message: localizedMessage });
  });
}

function getStoredSession() {
  return {
    name: storage.get('bruma_name'),
    reconnectToken: storage.get('bruma_reconnectToken'),
    hmacKey: storage.get('bruma_hmacKey'),
  };
}

function clearStoredSession() {
  storage.remove('bruma_name');
  storage.remove('bruma_reconnectToken');
  storage.remove('bruma_hmacKey');
  myUser = null;
  hmacKey = null;
}

async function signPayload(payload) {
  if (!hmacKey) return '';
  const encoder = new TextEncoder();
  const keyData = encoder.encode(hmacKey);
  const payloadData = encoder.encode(JSON.stringify(payload));
  const cryptoKey = await crypto.subtle.importKey(
    'raw', keyData, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
  );
  const signature = await crypto.subtle.sign('HMAC', cryptoKey, payloadData);
  return Array.from(new Uint8Array(signature))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
}

async function ensureKeyPair() {
  if (myPrivateKey && myPublicKeyJwk) return;
  try {
    const storedPriv = storage.get('bruma_privateKey');
    const storedPub = storage.get('bruma_publicKey');
    if (storedPriv && storedPub) {
      myPrivateKey = await crypto.subtle.importKey('jwk', JSON.parse(storedPriv), { name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
      myPublicKeyJwk = JSON.parse(storedPub);
      return;
    }
  } catch (e) {}
  const kp = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  myPrivateKey = kp.privateKey;
  myPublicKeyJwk = await crypto.subtle.exportKey('jwk', kp.publicKey);
  const privJwk = await crypto.subtle.exportKey('jwk', kp.privateKey);
  storage.set('bruma_privateKey', JSON.stringify(privJwk));
  storage.set('bruma_publicKey', JSON.stringify(myPublicKeyJwk));
}

async function join(name, reconnectToken) {
  if (!socket) return;
  await ensureKeyPair();
  socket.emit('session:join', { name, reconnectToken, publicKey: myPublicKeyJwk });
}

async function requestUsers() {
  if (!socket) return;
  const payload = {};
  const hmac = await signPayload(payload);
  socket.emit('users:list', { ...payload, hmac });
}

async function encryptMessage(recipientPubJwk, plaintext) {
  const recipientPub = await crypto.subtle.importKey('jwk', recipientPubJwk, { name: 'ECDH', namedCurve: 'P-256' }, true, []);
  const ephemeral = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const sharedBits = await crypto.subtle.deriveBits({ name: 'ECDH', public: recipientPub }, ephemeral.privateKey, 256);
  const aesKey = await crypto.subtle.importKey('raw', sharedBits, { name: 'AES-GCM' }, false, ['encrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, aesKey, new TextEncoder().encode(plaintext));
  const ephPubJwk = await crypto.subtle.exportKey('jwk', ephemeral.publicKey);
  const payload = JSON.stringify({
    e: ephPubJwk,
    i: btoa(String.fromCharCode(...iv)),
    c: btoa(String.fromCharCode(...new Uint8Array(ct))),
  });
  ownKeyCache.set(payload, aesKey);
  return payload;
}

async function sendMessage(targetUserId, text) {
  if (!socket) return;
  const recipient = (users || []).find(u => u.id === targetUserId);
  let payload = text;
  if (recipient && recipient.publicKey) {
    try {
      payload = await encryptMessage(recipient.publicKey, text);
    } catch (e) {
      // fallback: send plaintext
    }
  }
  const hmacPayload = { targetUserId, text: payload };
  const hmac = await signPayload(hmacPayload);
  socket.emit('room:send', { targetUserId, text: payload, hmac });
}

async function acceptRoom(roomId) {
  if (!socket) return;
  const payload = { roomId };
  const hmac = await signPayload(payload);
  socket.emit('room:accept', { ...payload, hmac });
}

async function blockUser(targetUserId, roomId) {
  if (!socket) return;
  const payload = { targetUserId, roomId };
  const hmac = await signPayload(payload);
  socket.emit('user:block', { ...payload, hmac });
}

async function unblockUser(targetUserId) {
  if (!socket) return;
  const payload = { targetUserId };
  const hmac = await signPayload(payload);
  socket.emit('user:unblock', { ...payload, hmac });
}

async function deleteRoom(roomId) {
  if (!socket) return;
  const payload = { roomId };
  const hmac = await signPayload(payload);
  socket.emit('room:delete', { ...payload, hmac });
}

async function leaveSession() {
  if (!socket) return;
  const payload = {};
  const hmac = await signPayload(payload);
  socket.emit('session:leave', { ...payload, hmac });
}

function disconnect() {
  if (socket) socket.disconnect();
}

function reconnect() {
  if (socket) socket.connect();
}

async function decryptMessage(payloadStr) {
  let parsed;
  try { parsed = JSON.parse(payloadStr); } catch (e) { return payloadStr; }
  if (!parsed || !parsed.e || !parsed.i || !parsed.c) return payloadStr;
  const iv = Uint8Array.from(atob(parsed.i), ch => ch.charCodeAt(0));
  const ct = Uint8Array.from(atob(parsed.c), ch => ch.charCodeAt(0));
  // own message: use cached key
  if (ownKeyCache.has(payloadStr)) {
    const key = ownKeyCache.get(payloadStr);
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ct);
    return new TextDecoder().decode(pt);
  }
  // received message: derive from own private key + ephemeral pub
  if (!myPrivateKey) return '[mensagem]';
  const ephPub = await crypto.subtle.importKey('jwk', parsed.e, { name: 'ECDH', namedCurve: 'P-256' }, true, []);
  const sharedBits = await crypto.subtle.deriveBits({ name: 'ECDH', public: ephPub }, myPrivateKey, 256);
  const aesKey = await crypto.subtle.importKey('raw', sharedBits, { name: 'AES-GCM' }, false, ['decrypt']);
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, aesKey, ct);
  return new TextDecoder().decode(pt);
}

function getMyUser() {
  return myUser;
}

function getUsers() {
  return users;
}

export {
  init,
  join,
  requestUsers,
  sendMessage,
  acceptRoom,
  blockUser,
  unblockUser,
  deleteRoom,
  leaveSession,
  disconnect,
  reconnect,
  getMyUser,
  getUsers,
  decryptMessage,
  getStoredSession,
  clearStoredSession,
  SOCKET_EVENTS,
};
