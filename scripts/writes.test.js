// Checks ticket creation, saving and the server-side lock check. No database needed.
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

Object.assign(process.env, {
  MONGO_URI: 'mongodb://127.0.0.1:27017/unused',
  NODE_ENV: 'production',
  FRONTEND_URL: 'https://helpdesk.example.com',
});

const app = require('../src/app');
const Ticket = require('../src/models/Ticket');
const lockStore = require('../src/services/lockStore');

const ID = '0123456789abcdef01234567';
let server;
let url;
let broadcasts = [];

before(async () => {
  app.set('io', { emit: (event, data) => broadcasts.push([event, data]) });
  await new Promise((resolve) => {
    server = app.listen(0, resolve);
  });
  url = `http://127.0.0.1:${server.address().port}/api/tickets`;
});
after(() => server.close());

beforeEach(() => {
  broadcasts = [];
  lockStore.releaseAllBySocket('holder');
});

const send = async (method, path, body) => {
  const res = await fetch(url + path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return [res.status, await res.json()];
};

// Stands in for the update, returning the changed ticket (or null if missing).
const mockUpdate = (t, ticket) =>
  t.mock.method(Ticket, 'findByIdAndUpdate', (id, changes) => ({
    lean: async () => ticket && { ...ticket, ...changes },
  }));

test('saving without any lock returns 409', async (t) => {
  const update = mockUpdate(t, { _id: ID });
  const [status, body] = await send('PATCH', `/${ID}`, { socketId: 'holder', status: 'resolved' });
  assert.equal(status, 409);
  assert.deepEqual(body, { success: false, message: 'Acquire the lock before editing' });
  assert.equal(update.mock.callCount(), 0);
  assert.deepEqual(broadcasts, []);
});

test('saving a ticket another socket holds returns 423 with their name', async (t) => {
  const update = mockUpdate(t, { _id: ID });
  lockStore.lock(ID, 'holder', 'Agent A');
  // Upper case must not slip past the lock.
  for (const path of [`/${ID}`, `/${ID.toUpperCase()}`]) {
    const [status, body] = await send('PATCH', path, { socketId: 'other', resolution: 'x' });
    assert.equal(status, 423);
    assert.deepEqual(body, { success: false, message: 'Ticket is locked by Agent A' });
  }
  assert.equal(update.mock.callCount(), 0);
  assert.deepEqual(broadcasts, []);
});

test('the holder saves, everyone is told, and the lock stays', async (t) => {
  const update = mockUpdate(t, { _id: ID, ticketNumber: 105 });
  lockStore.lock(ID, 'holder', 'Agent A');
  const [status, body] = await send('PATCH', `/${ID}`, {
    socketId: 'holder',
    resolution: '  Tractor replaced  ',
    status: 'resolved',
  });
  assert.equal(status, 200);
  assert.deepEqual(update.mock.calls[0].arguments[1], {
    resolution: 'Tractor replaced',
    status: 'resolved',
  });
  assert.deepEqual(broadcasts, [['ticket_updated', body.data]]);
  assert.equal(lockStore.get(ID).socketId, 'holder');
});

test('an invalid save returns 400 and changes nothing', async (t) => {
  const update = mockUpdate(t, { _id: ID });
  lockStore.lock(ID, 'holder', 'Agent A');
  const invalid = [
    { resolution: 'x' },
    { socketId: 'holder' },
    { socketId: 'holder', status: 'closed' },
    { socketId: 'holder', resolution: 7 },
    { socketId: 'holder', resolution: 'x', title: 'changed' },
    { socketId: 'holder', resolution: 'x', ticketNumber: 1 },
  ];
  for (const payload of invalid) {
    const [status, body] = await send('PATCH', `/${ID}`, payload);
    assert.equal(status, 400, JSON.stringify(payload));
    assert.equal(body.success, false);
  }
  const [badId] = await send('PATCH', '/105', { socketId: 'holder', resolution: 'x' });
  assert.equal(badId, 400);
  assert.equal(update.mock.callCount(), 0);
  assert.deepEqual(broadcasts, []);
});

test('saving a locked id that has no ticket returns 404', async (t) => {
  mockUpdate(t, null);
  lockStore.lock(ID, 'holder', 'Agent A');
  const [status] = await send('PATCH', `/${ID}`, { socketId: 'holder', resolution: 'x' });
  assert.equal(status, 404);
  assert.deepEqual(broadcasts, []);
});

// An in-memory stand-in for the numbering queries, slow enough to overlap.
const mockNumbers = (t, { takenOnce = [] } = {}) => {
  const numbers = [101, 130];
  const pause = () => new Promise((resolve) => setTimeout(resolve, 5));
  t.mock.method(Ticket, 'findOne', () => ({
    sort: () => ({
      select: () => ({
        lean: async () => {
          await pause();
          return { ticketNumber: Math.max(...numbers) };
        },
      }),
    }),
  }));
  t.mock.method(Ticket, 'create', async (doc) => {
    await pause();
    if (takenOnce.includes(doc.ticketNumber)) numbers.push(takenOnce.shift());
    if (numbers.includes(doc.ticketNumber)) throw Object.assign(new Error('dup'), { code: 11000 });
    numbers.push(doc.ticketNumber);
    return { toObject: () => doc };
  });
};

const newTicket = { title: 'Flat tyre', customerName: 'Account 31', description: 'Truck stopped.' };

test('simultaneous creates get different, consecutive numbers', async (t) => {
  mockNumbers(t);
  const results = await Promise.all(
    Array.from({ length: 10 }, () => send('POST', '', newTicket))
  );
  assert.ok(results.every(([status]) => status === 201));
  assert.deepEqual(
    results.map(([, body]) => body.data.ticketNumber).sort(),
    [131, 132, 133, 134, 135, 136, 137, 138, 139, 140]
  );
  assert.equal(broadcasts.filter(([event]) => event === 'ticket_created').length, 10);
});

test('a number taken by someone else is retried', async (t) => {
  mockNumbers(t, { takenOnce: [131] });
  const [status, body] = await send('POST', '', newTicket);
  assert.equal(status, 201);
  assert.equal(body.data.ticketNumber, 132);
});

test('an invalid new ticket returns 400 and is not broadcast', async (t) => {
  const create = t.mock.method(Ticket, 'create', async () => assert.fail('must not be called'));
  const invalid = [
    {},
    { ...newTicket, title: '   ' },
    { ...newTicket, priority: 'urgent' },
    { ...newTicket, ticketNumber: 1 },
    { ...newTicket, status: 'resolved' },
  ];
  for (const payload of invalid) {
    const [status] = await send('POST', '', payload);
    assert.equal(status, 400, JSON.stringify(payload));
  }
  assert.equal(create.mock.callCount(), 0);
  assert.deepEqual(broadcasts, []);
});
