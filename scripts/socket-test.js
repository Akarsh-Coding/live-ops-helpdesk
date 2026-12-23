// Two-client concurrency test against a RUNNING server.
//
//   npm run dev            (in one terminal)
//   npm run test:socket    (in another)
//
// SOCKET_URL picks another server, for example a deployed one.
// No database is used: ticket ids are random, valid-looking ObjectId strings.
const { describe, test, before, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { io } = require('socket.io-client');

const SERVER_URL = process.env.SOCKET_URL || 'http://localhost:5000';

let clients = [];

// A fresh id per case, so cases and earlier runs cannot affect each other.
const newTicketId = () => randomBytes(12).toString('hex');

const connect = () =>
  new Promise((resolve, reject) => {
    const socket = io(SERVER_URL, { transports: ['websocket'], reconnection: false });
    clients.push(socket);
    socket.once('connect', () => resolve(socket));
    socket.once('connect_error', (err) =>
      reject(new Error(`Cannot connect to ${SERVER_URL} (${err.message}). Is the server running?`))
    );
  });

const closeAll = () => {
  clients.forEach((socket) => socket.disconnect());
  clients = [];
};

// Sends an event and waits for its ack. A missing ack fails instead of hanging.
const send = (socket, event, ...payload) => socket.timeout(5000).emitWithAck(event, ...payload);

// Connects and joins. socket.snapshot resolves with the lock_snapshot it is sent.
const join = async (agentName) => {
  const socket = await connect();
  socket.snapshot = new Promise((resolve) => socket.once('lock_snapshot', resolve));
  assert.deepEqual(await send(socket, 'join_dashboard', { agentName }), { ok: true });
  return socket;
};

// The next `event` about this ticket. Call it BEFORE the action that causes it.
const nextEvent = (socket, event, ticketId, ms = 3000) =>
  new Promise((resolve, reject) => {
    const listener = (data) => {
      if (data.ticketId !== ticketId) return;
      clearTimeout(timer);
      socket.off(event, listener);
      resolve(data);
    };
    const timer = setTimeout(() => {
      socket.off(event, listener);
      reject(new Error(`No ${event} received within ${ms} ms`));
    }, ms);
    socket.on(event, listener);
  });

// Collects every `event` about this ticket that the socket receives.
const record = (socket, event, ticketId) => {
  const seen = [];
  socket.on(event, (data) => data.ticketId === ticketId && seen.push(data));
  return seen;
};

// Once this returns, anything the server sent the socket earlier has arrived.
const flush = (socket) => send(socket, 'lock_ticket', { ticketId: 'flush' });

// The current lock on a ticket, as a newly joining agent would see it.
const lockSeenByNewAgent = async (ticketId) => {
  const observer = await join('Observer');
  return (await observer.snapshot).find((lock) => lock.ticketId === ticketId);
};

describe(`ticket locking on ${SERVER_URL}`, () => {
  before(async () => {
    await connect();
    closeAll();
  });
  afterEach(closeAll);

  test('1. agent A locks a ticket and agent B is told who holds it', async () => {
    const ticketId = newTicketId();
    const a = await join('Agent A');
    const b = await join('Agent B');
    const locked = nextEvent(b, 'ticket_locked', ticketId);

    assert.deepEqual(await send(a, 'lock_ticket', { ticketId }), { ok: true });
    const event = await locked;
    assert.equal(event.lockedBy, 'Agent A');
    assert.ok(!Number.isNaN(Date.parse(event.lockedAt)), 'lockedAt is a date');
  });

  test('2. agent B cannot lock the same ticket, and the lock is unchanged', async () => {
    const ticketId = newTicketId();
    const a = await join('Agent A');
    const b = await join('Agent B');
    const events = record(a, 'ticket_locked', ticketId);
    await send(a, 'lock_ticket', { ticketId });

    assert.deepEqual(await send(b, 'lock_ticket', { ticketId }), {
      ok: false,
      code: 'ALREADY_LOCKED',
      lockedBy: 'Agent A',
    });
    await flush(a);
    assert.equal(events.length, 1, 'the refused request broadcasts nothing');
    const lock = await lockSeenByNewAgent(ticketId);
    assert.equal(lock.lockedBy, 'Agent A');
    assert.equal(lock.lockedAt, events[0].lockedAt);
  });

  test('3. race: 20 agents lock at the same moment and exactly one wins', async () => {
    const ticketId = newTicketId();
    const observer = await join('Observer');
    const events = record(observer, 'ticket_locked', ticketId);
    const agents = await Promise.all(Array.from({ length: 20 }, (_, i) => join(`Racer ${i + 1}`)));

    const replies = await Promise.all(
      agents.map((socket) => send(socket, 'lock_ticket', { ticketId }))
    );
    const winners = replies.flatMap((reply, i) => (reply.ok ? [`Racer ${i + 1}`] : []));
    assert.equal(winners.length, 1, `winners: ${winners.join(', ') || 'none'}`);
    for (const reply of replies.filter((r) => !r.ok)) {
      assert.equal(reply.code, 'ALREADY_LOCKED');
      assert.equal(reply.lockedBy, winners[0]);
    }
    await flush(observer);
    assert.equal(events.length, 1, 'one broadcast');
    assert.equal(events[0].lockedBy, winners[0]);
  });

  test('4. agent B cannot unlock the ticket agent A holds', async () => {
    const ticketId = newTicketId();
    const a = await join('Agent A');
    const b = await join('Agent B');
    const unlocks = record(a, 'ticket_unlocked', ticketId);
    await send(a, 'lock_ticket', { ticketId });

    assert.deepEqual(await send(b, 'unlock_ticket', { ticketId }), {
      ok: false,
      code: 'NOT_HOLDER',
    });
    await flush(a);
    assert.equal(unlocks.length, 0);
    assert.equal((await lockSeenByNewAgent(ticketId)).lockedBy, 'Agent A');
  });

  test('5. after agent A unlocks, agent B is told and can lock it', async () => {
    const ticketId = newTicketId();
    const a = await join('Agent A');
    const b = await join('Agent B');
    await send(a, 'lock_ticket', { ticketId });
    const unlocked = nextEvent(b, 'ticket_unlocked', ticketId);

    assert.deepEqual(await send(a, 'unlock_ticket', { ticketId }), { ok: true });
    assert.deepEqual(await unlocked, { ticketId, reason: 'released' });
    assert.deepEqual(await send(b, 'lock_ticket', { ticketId }), { ok: true });
  });

  test('6. ghost disconnect: agent A vanishes and the lock is released within 3s', async () => {
    const ticketId = newTicketId();
    const a = await join('Agent A');
    const b = await join('Agent B');
    await send(a, 'lock_ticket', { ticketId });
    const unlocked = nextEvent(b, 'ticket_unlocked', ticketId, 3000);

    // Cuts the transport underneath Socket.io: no unlock and no goodbye packet.
    a.io.engine.close();

    assert.deepEqual(await unlocked, { ticketId, reason: 'agent_disconnected' });
    assert.deepEqual(await send(b, 'lock_ticket', { ticketId }), { ok: true });
  });

  test('7. a late joiner is sent the existing lock', async () => {
    const ticketId = newTicketId();
    const a = await join('Agent A');
    await send(a, 'lock_ticket', { ticketId });

    const lock = await lockSeenByNewAgent(ticketId);
    assert.ok(lock, 'the lock is in lock_snapshot');
    assert.equal(lock.lockedBy, 'Agent A');
  });

  test('8. unjoined sockets and malformed payloads are refused', async () => {
    const ticketId = newTicketId();
    const stranger = await connect();
    for (const event of ['lock_ticket', 'unlock_ticket']) {
      const reply = await send(stranger, event, { ticketId });
      assert.equal(reply.ok, false, `${event} before joining`);
      assert.equal(reply.code, 'NOT_JOINED');
    }
    assert.equal((await send(stranger, 'join_dashboard', { agentName: '   ' })).ok, false);

    const a = await join('Agent A');
    for (const payload of [{}, null, 'text', { ticketId: '105' }, { ticketId: 105 }]) {
      for (const event of ['lock_ticket', 'unlock_ticket']) {
        const reply = await send(a, event, payload);
        assert.equal(reply.ok, false, `${event} ${JSON.stringify(payload)}`);
      }
    }
    assert.equal((await send(a, 'lock_ticket')).ok, false, 'no payload');
    a.emit('lock_ticket'); // no payload and no ack

    // The server is still up and working.
    assert.deepEqual(await send(a, 'lock_ticket', { ticketId }), { ok: true });
  });
});
