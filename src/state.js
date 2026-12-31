const { randomUUID } = require('crypto');

const users = new Map();    // userId -> User
const rooms = new Map();    // roomId -> Room

const MAX_MESSAGES = 10;

function createUser(name) {
  const trimmed = (typeof name === 'string' ? name : '').trim();
  if (trimmed.length < 1 || trimmed.length > 32) {
    throw new Error('Invalid name: must be 1-32 characters');
  }
  const userId = randomUUID();
  const reconnectToken = randomUUID();
  const hmacKey = randomUUID();
  const user = {
    id: userId,
    reconnectToken,
    hmacKey,
    name: trimmed,
    publicKey: null,
    socketId: null,
    blockedIds: new Set(),
    rooms: new Set(),
  };
  users.set(userId, user);
  return user;
}

function getUser(userId) {
  return users.get(userId);
}

function setUserPublicKey(userId, publicKey) {
  const user = users.get(userId);
  if (!user) return false;
  user.publicKey = publicKey;
  return true;
}

function getUserBySocket(socketId) {
  for (const user of users.values()) {
    if (user.socketId === socketId) return user;
  }
  return null;
}

function getUserByReconnectToken(reconnectToken) {
  if (!reconnectToken || typeof reconnectToken !== 'string') return null;
  for (const user of users.values()) {
    if (user.reconnectToken === reconnectToken) return user;
  }
  return null;
}

function isNameTaken(name) {
  if (!name || typeof name !== 'string') return false;
  const normalized = name.trim().toLowerCase();
  return Array.from(users.values()).some((user) =>
    user.name.toLowerCase() === normalized
  );
}

function getUsers() {
  return Array.from(users.values()).map((user) => ({
    id: user.id,
    name: user.name,
    blockedIds: new Set(user.blockedIds),
  }));
}

function clearState() {
  users.clear();
  rooms.clear();
}

function listUsers() {
  return Array.from(users.values()).map(u => ({
    id: u.id,
    name: u.name,
    publicKey: u.publicKey,
  }));
}

function getUsersVisibleTo(myUserId) {
  if (!myUserId) return listUsers();
  return Array.from(users.values()).filter((u) => {
    if (u.id === myUserId) return false;
    const blocker = users.get(u.id);
    if (blocker && blocker.blockedIds.has(myUserId)) return false;
    return true;
  }).map(u => ({
    id: u.id,
    name: u.name,
    publicKey: u.publicKey,
  }));
}

function removeUser(userId) {
  const user = users.get(userId);
  if (!user) return;

  // Snapshot room IDs to avoid modifying the Set during iteration
  const roomIds = Array.from(user.rooms);
  for (const roomId of roomIds) {
    leaveRoom(roomId, userId);
  }
  users.delete(userId);
}

function createRoom(participantIds, initiatorId) {
  if (!Array.isArray(participantIds) || participantIds.length < 2) {
    throw new Error('Invalid participants: need at least 2 users');
  }
  for (const uid of participantIds) {
    if (!users.has(uid)) {
      throw new Error(`Unknown participant: ${uid}`);
    }
  }

  const roomId = randomUUID();
  const room = {
    id: roomId,
    participants: [...participantIds],
    initiatorId,
    status: 'pending',
    messages: [],
  };
  rooms.set(roomId, room);
  for (const uid of participantIds) {
    const u = users.get(uid);
    u.rooms.add(roomId);
  }
  return room;
}

function getRoom(roomId) {
  return rooms.get(roomId);
}

function addMessage(roomId, senderId, text) {
  const room = rooms.get(roomId);
  if (!room) return null;
  if (!room.participants.includes(senderId)) return null;
  if (!text || typeof text !== 'string' || text.length < 1 || text.length > 4000) {
    return null;
  }
  const message = { id: randomUUID(), senderId, text, ts: Date.now() };
  room.messages.push(message);
  if (room.messages.length > MAX_MESSAGES) {
    room.messages = room.messages.slice(-MAX_MESSAGES);
  }
  return message;
}

function setRoomStatus(roomId, status) {
  const room = rooms.get(roomId);
  if (room) room.status = status;
  return room;
}

function deleteRoom(roomId) {
  const room = rooms.get(roomId);
  if (!room) return false;
  for (const uid of room.participants) {
    const u = users.get(uid);
    if (u) u.rooms.delete(roomId);
  }
  rooms.delete(roomId);
  return true;
}

function leaveRoom(roomId, userId) {
  const room = rooms.get(roomId);
  if (!room) return;
  const u = users.get(userId);
  if (u) u.rooms.delete(roomId);

  // Remove user from participants
  room.participants = room.participants.filter(p => p !== userId);

  // For 1-para-1 chat: if 0 or 1 participants remain, the room is useless -> delete
  if (room.participants.length <= 1) {
    // Clean up remaining participant's reference too
    for (const pid of room.participants) {
      const p = users.get(pid);
      if (p) p.rooms.delete(roomId);
    }
    rooms.delete(roomId);
  }
}

function isBlocked(userId, targetId) {
  const u = users.get(userId);
  return u && u.blockedIds.has(targetId);
}

function blockUser(userId, targetId) {
  const u = users.get(userId);
  if (u) u.blockedIds.add(targetId);
}

function unblockUser(userId, targetId) {
  const u = users.get(userId);
  if (u) u.blockedIds.delete(targetId);
}

function getUserRooms(userId) {
  const u = users.get(userId);
  return u ? Array.from(u.rooms).map(rid => rooms.get(rid)).filter(Boolean) : [];
}

function getRoomCount() {
  return rooms.size;
}

function getUserCount() {
  return users.size;
}

module.exports = {
  MAX_MESSAGES,
  createUser,
  getUser,
  getUserBySocket,
  getUserByReconnectToken,
  setUserPublicKey,
  isNameTaken,
  getUsers,
  clearState,
  listUsers,
  getUsersVisibleTo,
  removeUser,
  createRoom,
  getRoom,
  addMessage,
  setRoomStatus,
  deleteRoom,
  leaveRoom,
  isBlocked,
  blockUser,
  unblockUser,
  getUserRooms,
  getRoomCount,
  getUserCount,
};
