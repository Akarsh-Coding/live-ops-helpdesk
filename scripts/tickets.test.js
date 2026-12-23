// Checks the ticket model, seed data and read endpoints. No database needed.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

Object.assign(process.env, {
  MONGO_URI: 'mongodb://127.0.0.1:27017/unused',
  NODE_ENV: 'production',
  FRONTEND_URL: 'https://helpdesk.example.com',
});

const app = require('../src/app');
const Ticket = require('../src/models/Ticket');
const buildTickets = require('./ticketData');

let server;
let url;
const id = '0123456789abcdef01234567';

before(async () => {
  await new Promise((resolve) => {
    server = app.listen(0, resolve);
  });
  url = `http://127.0.0.1:${server.address().port}/api/tickets`;
});
after(() => server.close());

// Stands in for a Mongoose query that resolves to the given value.
const query = (value) => ({ sort: () => query(value), lean: async () => value });

test('the model has no lock fields', () => {
  assert.deepEqual(
    Object.keys(Ticket.schema.paths).filter((field) => /lock/i.test(field)),
    []
  );
});

test('seed tickets are valid, numbered from 101 and include 105', async () => {
  const tickets = buildTickets();
  assert.equal(tickets.length, 30);
  for (const [i, ticket] of tickets.entries()) {
    assert.equal(ticket.ticketNumber, 101 + i);
    await new Ticket(ticket).validate();
    assert.equal(ticket.resolution !== '', ticket.status === 'resolved');
  }
  assert.ok(tickets.some((ticket) => ticket.ticketNumber === 105));
});

test('GET /api/tickets returns the list', async (t) => {
  t.mock.method(Ticket, 'find', () => query([{ ticketNumber: 105 }]));
  const res = await fetch(url);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { success: true, data: [{ ticketNumber: 105 }] });
});

test('a malformed id returns 400 without querying', async (t) => {
  const findById = t.mock.method(Ticket, 'findById', () => query(null));
  for (const bad of ['105', 'abc', 'zzzzzzzzzzzzzzzzzzzzzzzz']) {
    const res = await fetch(`${url}/${bad}`);
    assert.equal(res.status, 400, bad);
    assert.equal((await res.json()).errors[0].field, 'id');
  }
  assert.equal(findById.mock.callCount(), 0);
});

test('a missing ticket returns 404', async (t) => {
  t.mock.method(Ticket, 'findById', () => query(null));
  const res = await fetch(`${url}/${id}`);
  assert.equal(res.status, 404);
  assert.deepEqual(await res.json(), { success: false, message: 'Ticket not found' });
});

test('an existing ticket is returned', async (t) => {
  t.mock.method(Ticket, 'findById', () => query({ _id: id, ticketNumber: 105 }));
  const res = await fetch(`${url}/${id}`);
  assert.equal(res.status, 200);
  assert.equal((await res.json()).data.ticketNumber, 105);
});
