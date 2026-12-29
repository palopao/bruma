const state = require('../src/state');

function resetState() {
  state.clearState();
}

describe('state - users', () => {
  beforeEach(resetState);

  test('server issues a unique reconnect token and can resolve it', () => {
    const a = state.createUser('Alice');
    const b = state.createUser('Bob');
    expect(a.reconnectToken).toBeDefined();
    expect(a.reconnectToken).not.toBe(b.reconnectToken);
    expect(state.getUserByReconnectToken(a.reconnectToken)).toBe(a);
  });

  test('nameTaken is case-insensitive', () => {
    state.createUser('Alice');
    expect(state.isNameTaken('alice')).toBe(true);
    expect(state.isNameTaken('Bob')).toBe(false);
  });

  test('internal Maps are not exported', () => {
    expect(state.users).toBeUndefined();
    expect(state.rooms).toBeUndefined();
  });

  test('createUser and getUser', () => {
    const u = state.createUser('Alice');
    expect(u.id).toBeDefined();
    expect(u.name).toBe('Alice');
    expect(u.blockedIds).toBeInstanceOf(Set);
    expect(u.rooms).toBeInstanceOf(Set);

    const found = state.getUser(u.id);
    expect(found).toEqual(u);
  });

  test('createUser rejects invalid names', () => {
    expect(() => state.createUser('')).toThrow();
    expect(() => state.createUser('   ')).toThrow();
    expect(() => state.createUser('a'.repeat(33))).toThrow();
    expect(() => state.createUser(null)).toThrow();
    expect(() => state.createUser(123)).toThrow();
  });

  test('listUsers returns id and name', () => {
    state.createUser('Alice');
    state.createUser('Bob');
    const list = state.listUsers();
    expect(list.length).toBe(2);
    expect(list[0]).toHaveProperty('id');
    expect(list[0]).toHaveProperty('name');
  });

  test('removeUser removes from users map', () => {
    const u = state.createUser('Carol');
    state.removeUser(u.id);
    expect(state.getUser(u.id)).toBeUndefined();
    expect(state.listUsers().length).toBe(0);
  });

  test('getUserCount returns correct count', () => {
    expect(state.getUserCount()).toBe(0);
    state.createUser('A');
    state.createUser('B');
    expect(state.getUserCount()).toBe(2);
    state.removeUser(state.listUsers()[0].id);
    expect(state.getUserCount()).toBe(1);
  });
});

describe('state - rooms and messages', () => {
  beforeEach(resetState);

  test('createRoom adds participants to both users', () => {
    const a = state.createUser('A');
    const b = state.createUser('B');
    const room = state.createRoom([a.id, b.id], a.id);
    expect(room.participants).toEqual([a.id, b.id]);
    expect(room.initiatorId).toBe(a.id);
    expect(room.status).toBe('pending');
    expect(room.messages).toEqual([]);

    expect(state.getUser(a.id).rooms.has(room.id)).toBe(true);
    expect(state.getUser(b.id).rooms.has(room.id)).toBe(true);
  });

  test('createRoom rejects invalid participants', () => {
    const a = state.createUser('A');
    expect(() => state.createRoom([], a.id)).toThrow();
    expect(() => state.createRoom([a.id], a.id)).toThrow();
    expect(() => state.createRoom(['unknown-id'], a.id)).toThrow();
  });

  test('addMessage respects MAX_MESSAGES limit', () => {
    const a = state.createUser('A');
    const b = state.createUser('B');
    const room = state.createRoom([a.id, b.id], a.id);

    for (let i = 0; i < 12; i++) {
      state.addMessage(room.id, a.id, `msg ${i}`);
    }

    const r = state.getRoom(room.id);
    expect(r.messages.length).toBe(state.MAX_MESSAGES);
    expect(r.messages[0].text).toBe('msg 2');
    expect(r.messages[state.MAX_MESSAGES - 1].text).toBe('msg 11');
  });

  test('addMessage rejects non-participant sender', () => {
    const a = state.createUser('A');
    const b = state.createUser('B');
    const c = state.createUser('C');
    const room = state.createRoom([a.id, b.id], a.id);
    const result = state.addMessage(room.id, c.id, 'cheating');
    expect(result).toBeNull();
  });

  test('addMessage rejects invalid text', () => {
    const a = state.createUser('A');
    const b = state.createUser('B');
    const room = state.createRoom([a.id, b.id], a.id);
    expect(state.addMessage(room.id, a.id, '')).toBeNull();
    expect(state.addMessage(room.id, a.id, 'a'.repeat(1001))).toBeNull();
    expect(state.addMessage(room.id, a.id, null)).toBeNull();
  });

  test('setRoomStatus changes status', () => {
    const a = state.createUser('A');
    const b = state.createUser('B');
    const room = state.createRoom([a.id, b.id], a.id);
    state.setRoomStatus(room.id, 'active');
    expect(state.getRoom(room.id).status).toBe('active');
  });

  test('deleteRoom removes room and clears user rooms', () => {
    const a = state.createUser('A');
    const b = state.createUser('B');
    const room = state.createRoom([a.id, b.id], a.id);
    const deleted = state.deleteRoom(room.id);
    expect(deleted).toBe(true);
    expect(state.getRoom(room.id)).toBeUndefined();
    expect(state.getUser(a.id).rooms.has(room.id)).toBe(false);
    expect(state.getUser(b.id).rooms.has(room.id)).toBe(false);
  });

  test('deleteRoom returns false for unknown room', () => {
    expect(state.deleteRoom('unknown')).toBe(false);
  });

  test('getRoomCount returns correct count', () => {
    expect(state.getRoomCount()).toBe(0);
    const a = state.createUser('A');
    const b = state.createUser('B');
    state.createRoom([a.id, b.id], a.id);
    expect(state.getRoomCount()).toBe(1);
  });
});

describe('state - leaveRoom deletes 1-para-1 rooms when participant leaves', () => {
  beforeEach(resetState);

  test('room is deleted when one participant leaves a 2-person room', () => {
    const a = state.createUser('A');
    const b = state.createUser('B');
    const room = state.createRoom([a.id, b.id], a.id);

    state.leaveRoom(room.id, a.id);

    expect(state.getRoom(room.id)).toBeUndefined();
    expect(state.getUser(b.id).rooms.has(room.id)).toBe(false);
  });

  test('removeUser cleans up all rooms for a user', () => {
    const a = state.createUser('A');
    const b = state.createUser('B');
    const c = state.createUser('C');
    const r1 = state.createRoom([a.id, b.id], a.id);
    const r2 = state.createRoom([a.id, c.id], a.id);

    state.removeUser(a.id);

    expect(state.getRoom(r1.id)).toBeUndefined();
    expect(state.getRoom(r2.id)).toBeUndefined();
    expect(state.getUser(b.id).rooms.has(r1.id)).toBe(false);
    expect(state.getUser(c.id).rooms.has(r2.id)).toBe(false);
    expect(state.getUserCount()).toBe(2);
    expect(state.getRoomCount()).toBe(0);
  });
});

describe('state - blocking', () => {
  beforeEach(resetState);

  test('blockUser and isBlocked', () => {
    const a = state.createUser('A');
    const b = state.createUser('B');
    expect(state.isBlocked(a.id, b.id)).toBe(false);
    state.blockUser(a.id, b.id);
    expect(state.isBlocked(a.id, b.id)).toBe(true);
    expect(state.isBlocked(b.id, a.id)).toBe(false);
  });

  test('unblockUser removes block', () => {
    const a = state.createUser('A');
    const b = state.createUser('B');
    state.blockUser(a.id, b.id);
    state.unblockUser(a.id, b.id);
    expect(state.isBlocked(a.id, b.id)).toBe(false);
  });
});

describe('state - getUserRooms', () => {
  beforeEach(resetState);

  test('returns rooms for a user', () => {
    const a = state.createUser('A');
    const b = state.createUser('B');
    const c = state.createUser('C');
    const r1 = state.createRoom([a.id, b.id], a.id);
    const r2 = state.createRoom([a.id, c.id], a.id);
    const rooms = state.getUserRooms(a.id);
    expect(rooms.length).toBe(2);
    expect(rooms.map(r => r.id).sort()).toEqual([r1.id, r2.id].sort());
  });

  test('returns empty array for unknown user', () => {
    expect(state.getUserRooms('unknown')).toEqual([]);
  });
});

describe('state - block flow integration', () => {
  beforeEach(resetState);

  test('blockUser then leaveRoom deletes the room between them', () => {
    const a = state.createUser('Alice');
    const b = state.createUser('Bob');
    const room = state.createRoom([a.id, b.id], a.id);
    state.setRoomStatus(room.id, 'active');

    // Alice blocks Bob
    state.blockUser(a.id, b.id);
    expect(state.isBlocked(a.id, b.id)).toBe(true);

    // Block flow: leave room for both, room gets deleted (1 participant left)
    state.leaveRoom(room.id, a.id);
    expect(state.getRoom(room.id)).toBeUndefined();
    expect(state.getUser(b.id).rooms.has(room.id)).toBe(false);
  });

  test('blocked user cannot be in same room', () => {
    const a = state.createUser('Alice');
    const b = state.createUser('Bob');
    state.createRoom([a.id, b.id], a.id);
    state.blockUser(a.id, b.id);

    // Both still have the room, but isBlocked prevents messaging
    expect(state.isBlocked(a.id, b.id)).toBe(true);
    expect(state.isBlocked(b.id, a.id)).toBe(false);
  });
});

describe('state - delete flow integration', () => {
  beforeEach(resetState);

  test('deleteRoom removes room and clears both participants', () => {
    const a = state.createUser('Alice');
    const b = state.createUser('Bob');
    const room = state.createRoom([a.id, b.id], a.id);
    state.addMessage(room.id, a.id, 'hello');
    state.addMessage(room.id, b.id, 'hi');

    const deleted = state.deleteRoom(room.id);
    expect(deleted).toBe(true);
    expect(state.getRoom(room.id)).toBeUndefined();
    expect(state.getUser(a.id).rooms.has(room.id)).toBe(false);
    expect(state.getUser(b.id).rooms.has(room.id)).toBe(false);
    expect(state.getRoomCount()).toBe(0);
  });
});

describe('state - leave session flow integration', () => {
  beforeEach(resetState);

  test('removeUser cleans up all rooms and notifies implicitly', () => {
    const a = state.createUser('Alice');
    const b = state.createUser('Bob');
    const c = state.createUser('Carol');
    const r1 = state.createRoom([a.id, b.id], a.id);
    const r2 = state.createRoom([a.id, c.id], a.id);

    expect(state.getRoomCount()).toBe(2);
    expect(state.getUserCount()).toBe(3);

    state.removeUser(a.id);

    // All of Alice's rooms are deleted
    expect(state.getRoom(r1.id)).toBeUndefined();
    expect(state.getRoom(r2.id)).toBeUndefined();
    // Other users no longer reference the deleted rooms
    expect(state.getUser(b.id).rooms.has(r1.id)).toBe(false);
    expect(state.getUser(c.id).rooms.has(r2.id)).toBe(false);
    // State counts updated
    expect(state.getUserCount()).toBe(2);
    expect(state.getRoomCount()).toBe(0);
  });
});

describe('state - getUsersVisibleTo', () => {
  beforeEach(resetState);

  test('returns all users except self when no blocks exist', () => {
    const a = state.createUser('Alice');
    const b = state.createUser('Bob');
    const c = state.createUser('Carol');

    const visibleToA = state.getUsersVisibleTo(a.id);
    expect(visibleToA.length).toBe(2);
    expect(visibleToA.map(u => u.id).sort()).toEqual([b.id, c.id].sort());
  });

  test('excludes users that blocked me', () => {
    const a = state.createUser('Alice');
    const b = state.createUser('Bob');
    const c = state.createUser('Carol');

    // Bob blocks Alice
    state.blockUser(b.id, a.id);

    const visibleToA = state.getUsersVisibleTo(a.id);
    expect(visibleToA.length).toBe(1);
    expect(visibleToA[0].id).toBe(c.id);

    const visibleToB = state.getUsersVisibleTo(b.id);
    expect(visibleToB.length).toBe(2); // Bob sees Alice and Carol
    expect(visibleToB.map(u => u.id).sort()).toEqual([a.id, c.id].sort());
  });

  test('excludes self from own visible list', () => {
    const a = state.createUser('Alice');
    const b = state.createUser('Bob');

    const visibleToA = state.getUsersVisibleTo(a.id);
    expect(visibleToA.length).toBe(1);
    expect(visibleToA[0].id).toBe(b.id);
    expect(visibleToA.find(u => u.id === a.id)).toBeUndefined();
  });

  test('returns empty list when all others blocked me', () => {
    const a = state.createUser('Alice');
    const b = state.createUser('Bob');
    const c = state.createUser('Carol');

    state.blockUser(b.id, a.id);
    state.blockUser(c.id, a.id);

    const visibleToA = state.getUsersVisibleTo(a.id);
    expect(visibleToA.length).toBe(0);
  });

  test('returns empty list for unknown userId', () => {
    const visible = state.getUsersVisibleTo('unknown-id');
    expect(visible.length).toBe(0);
  });

  test('if A blocks B, A still sees B (blocking is one-directional for visibility)', () => {
    const a = state.createUser('Alice');
    const b = state.createUser('Bob');

    state.blockUser(a.id, b.id);

    // Alice still sees Bob (Bob didn't block Alice)
    const visibleToA = state.getUsersVisibleTo(a.id);
    expect(visibleToA.length).toBe(1);
    expect(visibleToA[0].id).toBe(b.id);

    // But Bob does not see Alice (Alice blocked Bob)
    const visibleToB = state.getUsersVisibleTo(b.id);
    expect(visibleToB.length).toBe(0);
  });
});
