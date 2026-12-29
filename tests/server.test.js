const { httpServer } = require('../src/server');
const state = require('../src/state');

let port;

beforeAll((done) => {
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

// Don't close httpServer here - integration.test.js may need it
afterAll(() => {
  // Server stays open for integration tests
});

describe('server - http', () => {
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

  test('GET / returns HTML with Bruma UI elements', async () => {
    const res = await fetch(`http://localhost:${port}/`);
    const text = await res.text();
    expect(text).toContain('socket.io');
    expect(text).toContain('Entrar no chat');
    expect(text).toContain('/css/style.css');
    expect(text).toContain('/js/app.js');
    expect(text).toContain('/js/ui.js');
    expect(text).toContain('/js/socket-client.js');
  });

  test('GET /css/style.css returns CSS', async () => {
    const res = await fetch(`http://localhost:${port}/css/style.css`);
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain('--bg');
    expect(text).toContain('--accent');
    expect(text).toContain('#login-screen');
  });

  test('GET /js/app.js returns JavaScript', async () => {
    const res = await fetch(`http://localhost:${port}/js/app.js`);
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain('socket-client');
    expect(text).toContain('ui.js');
  });
});

describe('server - state integration', () => {
  test('createUser + createRoom + addMessage flow', () => {
    const a = state.createUser('Alice');
    const b = state.createUser('Bob');
    const room = state.createRoom([a.id, b.id], a.id);

    expect(room.status).toBe('pending');

    state.addMessage(room.id, a.id, 'hello');
    state.addMessage(room.id, b.id, 'hi');
    state.setRoomStatus(room.id, 'active');

    const r = state.getRoom(room.id);
    expect(r.messages.length).toBe(2);
    expect(r.status).toBe('active');
  });

  test('10-message limit in integration', () => {
    const a = state.createUser('Alice');
    const b = state.createUser('Bob');
    const room = state.createRoom([a.id, b.id], a.id);

    for (let i = 0; i < 15; i++) {
      state.addMessage(room.id, a.id, `msg ${i}`);
    }

    const r = state.getRoom(room.id);
    expect(r.messages.length).toBe(state.MAX_MESSAGES);
  });

  test('block then room is deleted via leaveRoom', () => {
    const a = state.createUser('Alice');
    const b = state.createUser('Bob');
    const room = state.createRoom([a.id, b.id], a.id);

    state.blockUser(a.id, b.id);
    expect(state.isBlocked(a.id, b.id)).toBe(true);

    // Simulate block flow: leave room for initiator
    state.leaveRoom(room.id, a.id);
    // leaveRoom deletes room when participants <= 1
    expect(state.getRoom(room.id)).toBeUndefined();
  });

  test('removeUser cleans up all rooms', () => {
    const a = state.createUser('Alice');
    const b = state.createUser('Bob');
    const c = state.createUser('Carol');

    state.createRoom([a.id, b.id], a.id);
    state.createRoom([a.id, c.id], a.id);
    expect(state.getRoomCount()).toBe(2);
    expect(state.getUserCount()).toBe(3);

    state.removeUser(a.id);
    expect(state.getRoomCount()).toBe(0);
    expect(state.getUserCount()).toBe(2);
  });

  test('disconnectTimers not needed for unit tests', () => {
    // Verifies state is isolated between tests
    expect(state.getUserCount()).toBe(0);
    expect(state.getRoomCount()).toBe(0);
  });
});
