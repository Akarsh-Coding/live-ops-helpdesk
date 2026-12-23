// Checks the lock store, then the lock events with real clients. No database needed.
const { test, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const { Server } = require('socket.io');
const { io: connect } = require('socket.io-client');
const lockStore = require('../src/services/lockStore');
const registerSocketHandlers = require('../src/sockets');

const T1 = '0123456789abcdef01234567';
const T2 = 'abcdefabcdefabcdefabcdef';
const T3 = '111111111111111111111111';

let server;
let io;
let url;
let clients = [];

before(async () => {
  server = http.createServer();
  io = new Server(server);
  registerSocketHandlers(io);
  await new Promise((resolve) => server.listen(0, resolve));
  url = `http://127.0.0.1:${server.address().port}`;
});
after(() => io.close());

const clearStore = () => {
  for (const socketId of ['s1', 's2']) lockStore.releaseAllBySocket(socketId);
  for (const client of clients) lockStore.releaseAllBySocket(client.serverId);
};
beforeEach(clearStore);
afterEach(() => {
  clearStore();
  clients.forEach((client) => client.disconnect());
  clients = [];
});

// A connected client that records the lock broadcasts it receives.
const agent = async (agentName) => {
  const socket = connect(url, { transports: ['websocket'], reconnection: false });
  await new Promise((resolve, reject) => {
    socket.once('connect', resolve);
    socket.once('connect_error', reject);
  });
  socket.serverId = socket.id;
  socket.events = [];
  socket.onAny((event, data) => {
    if (event !== 'lock_snapshot') socket.events.push([event, data]);
  });
  if (agentName) await socket.emitWithAck('join_dashboard', { agentName });
  clients.push(socket);
  return socket;
};

// Resolves once everything the server sent this socket so far has arrived.
const flush = (socket) => socket.emitWithAck('lock_ticket', 'flush');

const snapshotFor = async (agentName) => {
  const socket = await agent();
  const snapshot = new Promise((resolve) => socket.once('lock_snapshot', resolve));
  socket.emit('join_dashboard', { agentName });
  return snapshot;
};

test('store: first lock wins, and re-locking your own ticket changes nothing', () => {
  const first = lockStore.lock(T1, 's1', 'Agent A');
  assert.equal(first.ok, true);
  assert.equal(first.lock.socketId, 's1');
  assert.ok(!Number.isNaN(Date.parse(first.lock.lockedAt)));
  assert.deepEqual(lockStore.lock(T1, 's1', 'Renamed'), first);
  assert.deepEqual(lockStore.lock(T1, 's2', 'Agent B'), {
    ok: false,
    code: 'ALREADY_LOCKED',
    lockedBy: 'Agent A',
  });
});

test('store: only the holder can unlock', () => {
  assert.deepEqual(lockStore.unlock(T1, 's1'), { ok: false, code: 'NOT_LOCKED' });
  lockStore.lock(T1, 's1', 'Agent A');
  assert.deepEqual(lockStore.unlock(T1, 's2'), { ok: false, code: 'NOT_HOLDER' });
  assert.equal(lockStore.getAll().length, 1);
  assert.deepEqual(lockStore.unlock(T1, 's1'), { ok: true });
  assert.deepEqual(lockStore.getAll(), []);
});

test('store: releaseAllBySocket removes only that socket’s locks', () => {
  lockStore.lock(T1, 's1', 'Agent A');
  lockStore.lock(T2, 's2', 'Agent B');
  lockStore.lock(T3, 's1', 'Agent A');
  assert.deepEqual(lockStore.releaseAllBySocket('s1'), [T1, T3]);
  assert.deepEqual(lockStore.getAll().map((entry) => entry.ticketId), [T2]);
  assert.deepEqual(lockStore.releaseAllBySocket('s1'), []);
});

test('a lock is broadcast to everyone under the joined name, not the payload', async () => {
  const a = await agent('Agent A');
  const b = await agent('Agent B');
  const reply = await a.emitWithAck('lock_ticket', { ticketId: T1, agentName: 'Somebody Else' });
  assert.deepEqual(reply, { ok: true });
  await Promise.all([flush(a), flush(b)]);
  for (const socket of [a, b]) {
    assert.equal(socket.events.length, 1);
    const [event, data] = socket.events[0];
    assert.equal(event, 'ticket_locked');
    assert.deepEqual(Object.keys(data), ['ticketId', 'lockedBy', 'lockedAt']);
    assert.equal(data.ticketId, T1);
    assert.equal(data.lockedBy, 'Agent A');
  }
});

test('a second agent is refused and nothing is broadcast', async () => {
  const a = await agent('Agent A');
  const b = await agent('Agent B');
  await a.emitWithAck('lock_ticket', { ticketId: T2 });
  await flush(b);
  b.events = [];
  // Same ticket in upper case must still count as the same ticket.
  const reply = await b.emitWithAck('lock_ticket', { ticketId: T2.toUpperCase() });
  assert.deepEqual(reply, { ok: false, code: 'ALREADY_LOCKED', lockedBy: 'Agent A' });
  await flush(a);
  assert.equal(a.events.length, 1);
  assert.equal(b.events.length, 0);
});

test('simultaneous requests for one ticket give exactly one winner', async () => {
  const agents = await Promise.all(['A', 'B', 'C', 'D', 'E'].map((name) => agent(name)));
  const replies = await Promise.all(
    agents.map((socket) => socket.emitWithAck('lock_ticket', { ticketId: T1 }))
  );
  assert.equal(replies.filter((reply) => reply.ok).length, 1);
  assert.equal(replies.filter((reply) => reply.code === 'ALREADY_LOCKED').length, 4);
  assert.equal(lockStore.getAll().length, 1);
});

test('only the holder can unlock, and the release is broadcast', async () => {
  const a = await agent('Agent A');
  const b = await agent('Agent B');
  await a.emitWithAck('lock_ticket', { ticketId: T1 });
  assert.deepEqual(await b.emitWithAck('unlock_ticket', { ticketId: T1 }), {
    ok: false,
    code: 'NOT_HOLDER',
  });
  await Promise.all([flush(a), flush(b)]);
  assert.ok(!b.events.some(([event]) => event === 'ticket_unlocked'));

  assert.deepEqual(await a.emitWithAck('unlock_ticket', { ticketId: T1 }), { ok: true });
  await flush(b);
  assert.deepEqual(b.events.at(-1), ['ticket_unlocked', { ticketId: T1, reason: 'released' }]);
  assert.deepEqual(await a.emitWithAck('unlock_ticket', { ticketId: T1 }), {
    ok: false,
    code: 'NOT_LOCKED',
  });
});

test('a socket that has not joined is rejected for both events', async () => {
  const stranger = await agent();
  for (const event of ['lock_ticket', 'unlock_ticket']) {
    const reply = await stranger.emitWithAck(event, { ticketId: T1, agentName: 'Agent X' });
    assert.equal(reply.ok, false);
    assert.equal(reply.code, 'NOT_JOINED');
  }
  assert.deepEqual(lockStore.getAll(), []);
});

test('invalid ticket ids are rejected without crashing', async () => {
  const a = await agent('Agent A');
  const invalid = [{}, null, T1, { ticketId: '105' }, { ticketId: `${T1}0` },
    { ticketId: 'z'.repeat(24) }, { ticketId: 105 }, { ticketId: [T1] }];
  for (const event of ['lock_ticket', 'unlock_ticket']) {
    for (const payload of invalid) {
      const reply = await a.emitWithAck(event, payload);
      assert.equal(reply.code, 'INVALID_PAYLOAD', `${event} ${JSON.stringify(payload)}`);
    }
    a.emit(event);
    a.emit(event, { ticketId: 'bad' });
  }
  assert.deepEqual(lockStore.getAll(), []);
  assert.deepEqual(await a.emitWithAck('lock_ticket', { ticketId: T1 }), { ok: true });
});

test('a late joiner receives the existing locks', async () => {
  const a = await agent('Agent A');
  await a.emitWithAck('lock_ticket', { ticketId: T1 });
  const snapshot = await snapshotFor('Agent C');
  assert.equal(snapshot.length, 1);
  assert.deepEqual(Object.keys(snapshot[0]), ['ticketId', 'lockedBy', 'lockedAt']);
  assert.equal(snapshot[0].ticketId, T1);
  assert.equal(snapshot[0].lockedBy, 'Agent A');
});

// Resolves with the next `count` ticket_unlocked events this socket receives.
const unlocks = (socket, count) =>
  new Promise((resolve) => {
    const seen = [];
    socket.on('ticket_unlocked', (data) => {
      seen.push(data);
      if (seen.length === count) resolve(seen);
    });
  });

test('disconnect releases only that socket’s locks and tells everyone', async () => {
  const a = await agent('Agent A');
  const b = await agent('Agent B');
  await a.emitWithAck('lock_ticket', { ticketId: T1 });
  await a.emitWithAck('lock_ticket', { ticketId: T3 });
  await b.emitWithAck('lock_ticket', { ticketId: T2 });

  const released = unlocks(b, 2);
  a.disconnect();
  assert.deepEqual(await released, [
    { ticketId: T1, reason: 'agent_disconnected' },
    { ticketId: T3, reason: 'agent_disconnected' },
  ]);
  assert.deepEqual(lockStore.getAll().map((entry) => entry.ticketId), [T2]);
  assert.deepEqual(await b.emitWithAck('lock_ticket', { ticketId: T1 }), { ok: true });
});

test('disconnecting with no locks emits nothing', async () => {
  const a = await agent('Agent A');
  const idle = await agent('Agent B');
  const stranger = await agent();
  await a.emitWithAck('lock_ticket', { ticketId: T1 });
  await flush(a);
  a.events = [];

  const sockets = [idle, stranger].map((socket) => io.sockets.sockets.get(socket.id));
  const gone = sockets.map((socket) => new Promise((resolve) => socket.on('disconnect', resolve)));
  idle.disconnect();
  stranger.disconnect();
  await Promise.all(gone);
  await flush(a);
  assert.deepEqual(a.events, []);
  assert.equal(lockStore.getAll().length, 1);
});

// A bare WebSocket agent that locks T1 and never answers the server's pings.
const ghost = (port) =>
  new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/socket.io/?EIO=4&transport=websocket`);
    ws.onerror = reject;
    ws.onmessage = ({ data }) => {
      if (data.startsWith('0')) ws.send('40');
      else if (data.startsWith('40')) {
        ws.send('42["join_dashboard",{"agentName":"Ghost"}]');
        ws.send(`420["lock_ticket",{"ticketId":"${T1}"}]`);
      } else if (data.startsWith('430')) resolve(ws);
    };
  });

test('a silently dropped connection is released by the ping timeout', async () => {
  const quickServer = http.createServer();
  const quickIo = new Server(quickServer, { pingInterval: 200, pingTimeout: 100 });
  registerSocketHandlers(quickIo);
  await new Promise((resolve) => quickServer.listen(0, resolve));

  const reason = new Promise((resolve) =>
    quickIo.on('connection', (socket) => socket.on('disconnect', resolve))
  );
  const ws = await ghost(quickServer.address().port);
  assert.equal(lockStore.getAll().length, 1);
  assert.equal(await reason, 'ping timeout');
  assert.deepEqual(lockStore.getAll(), []);

  ws.close();
  await quickIo.close();
});
