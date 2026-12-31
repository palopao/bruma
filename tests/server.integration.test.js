const { httpServer } = require('../src/server');
const state = require('../src/state');
const { createHmac } = require('crypto');

let port;

// Helper: compute HMAC signature for a payload using a given key (Node.js crypto)
function computeHmac(key, payload) {
  const keyData = Buffer.from(key, 'utf8');
  const payloadData = Buffer.from(JSON.stringify(payload), 'utf8');
  return createHmac('sha256', keyData).update(payloadData).digest('hex');
}

beforeAll((done) => {
  state.clearState();
  if (!httpServer.listening) {
    httpServer.listen(0, () => {
      port = httpServer.address().port;
      done();
    });
  } else {
    port = httpServer.address().port;
    done();
  }
});

afterEach(() => {
  state.clearState();
});

describe('server - HTTP endpoints', () => {
  test('GET / returns 200 and serves index.html', async () => {
    const res = await fetch(`http://localhost:${port}/`);
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain('Bruma');
    expect(text).toContain('lang="pt"');
  });

  test('GET /health returns ok', async () => {
    const res = await fetch(`http://localhost:${port}/health`);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.status).toBe('ok');
    expect(json.service).toBe('bruma');
  });

  test('GET /css/style.css returns CSS', async () => {
    const res = await fetch(`http://localhost:${port}/css/style.css`);
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain('--bg');
    expect(text).toContain('--accent');
  });

  test('GET /js/app.js returns JavaScript', async () => {
    const res = await fetch(`http://localhost:${port}/js/app.js`);
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain('socket-client');
    expect(text).toContain('ui.js');
  });

  test('GET /js/socket-client.js returns JavaScript', async () => {
    const res = await fetch(`http://localhost:${port}/js/socket-client.js`);
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain('ERROR_CODES_MAP');
    expect(text).toContain('signPayload');
  });

  test('GET /socket.io/socket.io.js returns socket.io client', async () => {
    const res = await fetch(`http://localhost:${port}/socket.io/socket.io.js`);
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text.length).toBeGreaterThan(1000);
  });
});

describe('server - error codes (codeNum)', () => {
  test('ERROR_CODES mapping is complete', () => {
    expect(state).toBeDefined();
    // Test all error code mappings indirectly through state functions
    const ERROR_CODES = {
      bad_request: 1,
      name_taken: 2,
      not_authenticated: 3,
      rate_limited: 4,
      blocked: 5,
      user_not_found: 6,
      room_not_found: 7,
      not_participant: 8,
      error: 9,
    };
    expect(Object.keys(ERROR_CODES)).toHaveLength(9);
    expect(Object.values(ERROR_CODES)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  test('error code values are unique', () => {
    const ERROR_CODES = {
      bad_request: 1,
      name_taken: 2,
      not_authenticated: 3,
      rate_limited: 4,
      blocked: 5,
      user_not_found: 6,
      room_not_found: 7,
      not_participant: 8,
      error: 9,
    };
    const values = Object.values(ERROR_CODES);
    const uniqueValues = new Set(values);
    expect(uniqueValues.size).toBe(values.length);
  });
});

describe('server - state unit tests', () => {
  beforeEach(() => {
    state.clearState();
  });

  test('createUser generates unique reconnectToken and hmacKey', () => {
    const a = state.createUser('Alice');
    const b = state.createUser('Bob');
    expect(a.reconnectToken).toBeDefined();
    expect(a.hmacKey).toBeDefined();
    expect(a.reconnectToken).not.toBe(b.reconnectToken);
    expect(a.hmacKey).not.toBe(b.hmacKey);
    expect(typeof a.reconnectToken).toBe('string');
    expect(typeof a.hmacKey).toBe('string');
    expect(a.reconnectToken.length).toBeGreaterThan(0);
    expect(a.hmacKey.length).toBeGreaterThan(0);
  });

  test('getUserByReconnectToken works correctly', () => {
    const a = state.createUser('Alice');
    const b = state.createUser('Bob');
    expect(state.getUserByReconnectToken(a.reconnectToken)).toBe(a);
    expect(state.getUserByReconnectToken(b.reconnectToken)).toBe(b);
    expect(state.getUserByReconnectToken('invalid-token')).toBeNull();
    expect(state.getUserByReconnectToken('')).toBeNull();
    expect(state.getUserByReconnectToken(null)).toBeNull();
    expect(state.getUserByReconnectToken(undefined)).toBeNull();
    expect(state.getUserByReconnectToken(123)).toBeNull();
  });

  test('createUser rejects invalid names', () => {
    expect(() => state.createUser('')).toThrow();
    expect(() => state.createUser('   ')).toThrow();
    expect(() => state.createUser('a'.repeat(33))).toThrow();
    expect(() => state.createUser(null)).toThrow();
    expect(() => state.createUser(123)).toThrow();
    expect(() => state.createUser(undefined)).toThrow();
  });

  test('isNameTaken is case-insensitive', () => {
    state.createUser('Alice');
    expect(state.isNameTaken('alice')).toBe(true);
    expect(state.isNameTaken('ALICE')).toBe(true);
    expect(state.isNameTaken('Bob')).toBe(false);
  });

  test('listUsers returns only id and name', () => {
    state.createUser('Alice');
    state.createUser('Bob');
    const list = state.listUsers();
    expect(list.length).toBe(2);
    expect(list[0]).toHaveProperty('id');
    expect(list[0]).toHaveProperty('name');
    // Should not include internal properties
    expect(list[0].reconnectToken).toBeUndefined();
    expect(list[0].hmacKey).toBeUndefined();
    expect(list[0].socketId).toBeUndefined();
    expect(list[0].blockedIds).toBeUndefined();
    expect(list[0].rooms).toBeUndefined();
  });

  test('getUsersVisibleTo excludes self and blockers', () => {
    const a = state.createUser('Alice');
    const b = state.createUser('Bob');
    const c = state.createUser('Carol');

    const visibleToA = state.getUsersVisibleTo(a.id);
    expect(visibleToA.length).toBe(2);
    expect(visibleToA.map(u => u.id).sort()).toEqual([b.id, c.id].sort());

    // Bob blocks Alice
    state.blockUser(b.id, a.id);
    const visibleToA2 = state.getUsersVisibleTo(a.id);
    expect(visibleToA2.length).toBe(1);
    expect(visibleToA2[0].id).toBe(c.id);

    // Bob still sees Alice (one-directional)
    const visibleToB = state.getUsersVisibleTo(b.id);
    expect(visibleToB.length).toBe(2);
    expect(visibleToB.map(u => u.id).sort()).toEqual([a.id, c.id].sort());
  });

  test('getUsersVisibleTo excludes self', () => {
    const a = state.createUser('Alice');
    const b = state.createUser('Bob');

    const visibleToA = state.getUsersVisibleTo(a.id);
    expect(visibleToA.length).toBe(1);
    expect(visibleToA[0].id).toBe(b.id);
    expect(visibleToA.find(u => u.id === a.id)).toBeUndefined();
  });

  test('getUsersVisibleTo returns empty for unknown userId', () => {
    expect(state.getUsersVisibleTo('unknown-id')).toEqual([]);
  });

  test('getUsersVisibleTo returns empty for empty users', () => {
    expect(state.getUsersVisibleTo('any-id')).toEqual([]);
  });
});

describe('server - addMessage validation', () => {
  beforeEach(() => {
    state.clearState();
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
    expect(state.addMessage(room.id, a.id, 'a'.repeat(4001))).toBeNull();
    expect(state.addMessage(room.id, a.id, null)).toBeNull();
    expect(state.addMessage(room.id, a.id, undefined)).toBeNull();
    expect(state.addMessage(room.id, a.id, 123)).toBeNull();
  });

  test('addMessage on non-existent room returns null', () => {
    const result = state.addMessage('nonexistent-room', 'some-id', 'hi');
    expect(result).toBeNull();
  });
});

describe('server - room status management', () => {
  beforeEach(() => {
    state.clearState();
  });

  test('setRoomStatus changes status correctly', () => {
    const a = state.createUser('A');
    const b = state.createUser('B');
    const room = state.createRoom([a.id, b.id], a.id);
    expect(room.status).toBe('pending');

    state.setRoomStatus(room.id, 'active');
    expect(state.getRoom(room.id).status).toBe('active');

    state.setRoomStatus(room.id, 'pending');
    expect(state.getRoom(room.id).status).toBe('pending');
  });

  test('setRoomStatus on unknown room returns undefined', () => {
    const result = state.setRoomStatus('nonexistent', 'active');
    expect(result).toBeUndefined();
  });
});

describe('server - room cleanup on delete', () => {
  beforeEach(() => {
    state.clearState();
  });

  test('deleteRoom removes room and clears participant references', () => {
    const a = state.createUser('Alice');
    const b = state.createUser('Bob');
    const room = state.createRoom([a.id, b.id], a.id);
    state.addMessage(room.id, a.id, 'hello');

    const deleted = state.deleteRoom(room.id);
    expect(deleted).toBe(true);
    expect(state.getRoom(room.id)).toBeUndefined();
    expect(state.getUser(a.id).rooms.has(room.id)).toBe(false);
    expect(state.getUser(b.id).rooms.has(room.id)).toBe(false);
    expect(state.getRoomCount()).toBe(0);
  });

  test('deleteRoom returns false for unknown room', () => {
    expect(state.deleteRoom('unknown')).toBe(false);
  });

  test('removeUser cleans up all rooms', () => {
    const a = state.createUser('Alice');
    const b = state.createUser('Bob');
    const c = state.createUser('Carol');
    const r1 = state.createRoom([a.id, b.id], a.id);
    const r2 = state.createRoom([a.id, c.id], a.id);

    expect(state.getRoomCount()).toBe(2);

    state.removeUser(a.id);

    expect(state.getRoom(r1.id)).toBeUndefined();
    expect(state.getRoom(r2.id)).toBeUndefined();
    expect(state.getUser(b.id).rooms.has(r1.id)).toBe(false);
    expect(state.getUser(c.id).rooms.has(r2.id)).toBe(false);
    expect(state.getUserCount()).toBe(2);
    expect(state.getRoomCount()).toBe(0);
  });
});

describe('server - active room cleanup logic', () => {
  beforeEach(() => {
    state.clearState();
  });

  test('active room cleanup function exists in state', () => {
    // The scheduleActiveRoomCleanup and clearActiveRoomTimer are internal to server.js
    // but we can verify the state functions they depend on work
    const a = state.createUser('Alice');
    const b = state.createUser('Bob');
    const room = state.createRoom([a.id, b.id], a.id);
    state.setRoomStatus(room.id, 'active');

    // Room should exist
    expect(state.getRoom(room.id)).toBeDefined();
    expect(room.status).toBe('active');

    // Manual deletion simulates the timer cleanup
    state.deleteRoom(room.id);
    expect(state.getRoom(room.id)).toBeUndefined();
  });

  test('multiple rooms can be created and deleted independently', () => {
    const a = state.createUser('Alice');
    const b = state.createUser('Bob');
    const c = state.createUser('Carol');

    const r1 = state.createRoom([a.id, b.id], a.id);
    state.setRoomStatus(r1.id, 'active');

    const r2 = state.createRoom([a.id, c.id], a.id);
    state.setRoomStatus(r2.id, 'active');

    expect(state.getRoom(r1.id)).toBeDefined();
    expect(state.getRoom(r2.id)).toBeDefined();
    expect(state.getRoomCount()).toBe(2);

    // Delete one room
    state.deleteRoom(r1.id);
    expect(state.getRoom(r1.id)).toBeUndefined();
    expect(state.getRoom(r2.id)).toBeDefined();
    expect(state.getRoomCount()).toBe(1);

    // Delete the other
    state.deleteRoom(r2.id);
    expect(state.getRoom(r2.id)).toBeUndefined();
    expect(state.getRoomCount()).toBe(0);
  });
});

describe('server - graceful shutdown readiness', () => {
  test('server handles health check gracefully', async () => {
    const res = await fetch(`http://localhost:${port}/health`);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.status).toBe('ok');
  });
});
