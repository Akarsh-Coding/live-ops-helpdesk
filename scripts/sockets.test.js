// Checks Socket.io options and join_dashboard with a real client. No database needed.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const { Server } = require('socket.io');
const { io: connect } = require('socket.io-client');
const { allowedOrigins, socketOptions } = require('../src/config/socket');
const registerSocketHandlers = require('../src/sockets');
const { DASHBOARD_ROOM } = require('../src/sockets/rooms');

const FRONTEND = 'https://helpdesk.example.com';

let server;
let io;
let url;
const clients = [];

before(async () => {
  server = http.createServer();
  io = new Server(server, socketOptions({ frontendUrl: FRONTEND, nodeEnv: 'production' }));
  registerSocketHandlers(io);
  await new Promise((resolve) => server.listen(0, resolve));
  url = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  clients.forEach((client) => client.disconnect());
  await io.close();
});

const client = (options = {}) =>
  new Promise((resolve, reject) => {
    const socket = connect(url, { transports: ['websocket'], reconnection: false, ...options });
    clients.push(socket);
    socket.once('connect', () => resolve(socket));
    socket.once('connect_error', reject);
  });

const serverSide = (socket) => io.sockets.sockets.get(socket.id);

test('production allows only the frontend; development adds the Vite origin', () => {
  assert.deepEqual(allowedOrigins({ frontendUrl: FRONTEND, nodeEnv: 'production' }), [FRONTEND]);
  assert.deepEqual(allowedOrigins({ frontendUrl: FRONTEND, nodeEnv: 'development' }), [
    FRONTEND,
    'http://localhost:5173',
  ]);
});

test('ping settings are 10s and 5s', () => {
  assert.equal(io.engine.opts.pingInterval, 10000);
  assert.equal(io.engine.opts.pingTimeout, 5000);
});

test('polling sends CORS headers to the frontend only', async () => {
  const handshake = (origin) =>
    fetch(`${url}/socket.io/?EIO=4&transport=polling`, { headers: { Origin: origin } });
  const allowed = await handshake(FRONTEND);
  assert.equal(allowed.status, 200);
  assert.equal(allowed.headers.get('access-control-allow-origin'), FRONTEND);
  for (const origin of ['https://other.example.com', 'http://localhost:5173', `${FRONTEND}/`]) {
    const refused = await handshake(origin);
    assert.equal(refused.status, 403, origin);
    assert.equal(refused.headers.get('access-control-allow-origin'), null, origin);
  }
});

test('WebSocket handshakes are checked against the same origins', async () => {
  await client({ extraHeaders: { Origin: FRONTEND } });
  await assert.rejects(client({ extraHeaders: { Origin: 'https://other.example.com' } }));
});

test('join_dashboard stores the trimmed name, joins the room and sends the snapshot', async () => {
  const socket = await client();
  const events = [];
  const snapshot = new Promise((resolve) => socket.once('lock_snapshot', resolve));
  socket.once('lock_snapshot', () => events.push('snapshot'));
  socket.emit('join_dashboard', { agentName: '  Agent A  ' }, (reply) => events.push(reply));
  assert.deepEqual(await snapshot, []);
  assert.deepEqual(events, [{ ok: true }, 'snapshot']);
  assert.equal(serverSide(socket).data.agentName, 'Agent A');
  assert.ok(serverSide(socket).rooms.has(DASHBOARD_ROOM));
});

test('a 40 character name is accepted', async () => {
  const socket = await client();
  const reply = await socket.emitWithAck('join_dashboard', { agentName: 'a'.repeat(40) });
  assert.deepEqual(reply, { ok: true });
});

test('invalid payloads get an error ack and no snapshot', async () => {
  const socket = await client();
  let snapshots = 0;
  socket.on('lock_snapshot', () => (snapshots += 1));
  const invalid = [
    {},
    { agentName: '' },
    { agentName: '   ' },
    { agentName: 'a'.repeat(41) },
    { agentName: 7 },
    'Agent A',
    null,
    [],
  ];
  for (const payload of invalid) {
    const reply = await socket.emitWithAck('join_dashboard', payload);
    assert.equal(reply.ok, false, JSON.stringify(payload));
    assert.equal(typeof reply.message, 'string');
  }
  assert.equal((await socket.emitWithAck('join_dashboard')).ok, false, 'no payload');
  assert.equal(snapshots, 0);
  assert.equal(serverSide(socket).data.agentName, undefined);
  assert.ok(!serverSide(socket).rooms.has(DASHBOARD_ROOM));
});

test('a missing ack does not break the server', async () => {
  const socket = await client();
  socket.emit('join_dashboard');
  socket.emit('join_dashboard', 'bad', 'extra');
  const snapshot = new Promise((resolve) => socket.once('lock_snapshot', resolve));
  socket.emit('join_dashboard', { agentName: 'Agent B' });
  assert.deepEqual(await snapshot, []);
});
