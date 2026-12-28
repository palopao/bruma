/**
 * Socket client module for Bruma chat.
 * Handles WebSocket connection and all socket.io events.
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
let storedSession = null;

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
    if (sess.userId && sess.name && !myUser) {
      join(sess.name);
    }
  });

  socket.on(SOCKET_EVENTS.DISCONNECT, () => {
    if (callbacks.onDisconnect) callbacks.onDisconnect();
  });

  socket.on(SOCKET_EVENTS.SESSION_READY, ({ userId, name }) => {
    myUser = { id: userId, name };
    storage.set('bruma_userId', userId);
    storage.set('bruma_name', name);
    if (callbacks.onSessionReady) callbacks.onSessionReady({ userId, name });
  });

  socket.on(SOCKET_EVENTS.USERS_SYNC, ({ users: userList }) => {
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

  socket.on(SOCKET_EVENTS.ERROR, ({ code, message }) => {
    if (callbacks.onError) callbacks.onError({ code, message });
  });
}

function getStoredSession() {
  return {
    userId: storage.get('bruma_userId'),
    name: storage.get('bruma_name'),
  };
}

function clearStoredSession() {
  storage.remove('bruma_userId');
  storage.remove('bruma_name');
  myUser = null;
}

function join(name) {
  if (!socket) return;
  socket.emit('session:join', { name });
}

function requestUsers() {
  if (!socket) return;
  socket.emit('users:list');
}

function sendMessage(targetUserId, text) {
  if (!socket) return;
  socket.emit('room:send', { targetUserId, text });
}

function acceptRoom(roomId) {
  if (!socket) return;
  socket.emit('room:accept', { roomId });
}

function blockUser(targetUserId, roomId) {
  if (!socket) return;
  socket.emit('user:block', { targetUserId, roomId });
}

function deleteRoom(roomId) {
  if (!socket) return;
  socket.emit('room:delete', { roomId });
}

function leaveSession() {
  if (!socket) return;
  socket.emit('session:leave');
}

function disconnect() {
  if (socket) socket.disconnect();
}

function getMyUser() {
  return myUser;
}

export {
  init,
  join,
  requestUsers,
  sendMessage,
  acceptRoom,
  blockUser,
  deleteRoom,
  leaveSession,
  disconnect,
  getMyUser,
  getStoredSession,
  clearStoredSession,
  SOCKET_EVENTS,
};
