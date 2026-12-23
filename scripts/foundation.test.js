// Checks the startup validation, health route and error shape. No database needed.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('path');

const root = path.join(__dirname, '..');

// Set before app.js loads, so these win over anything in .env.
Object.assign(process.env, {
  MONGO_URI: 'mongodb://127.0.0.1:27017/unused',
  NODE_ENV: 'production',
  FRONTEND_URL: 'https://helpdesk.example.com/',
});

const express = require('express');
const mongoose = require('mongoose');
const { z } = require('zod');
const app = require('../src/app');
const asyncHandler = require('../src/middleware/asyncHandler');
const validate = require('../src/middleware/validate');
const { errorHandler } = require('../src/middleware/errorHandler');

// Throwaway routes that trigger each kind of error.
const probe = express();
probe.use(express.json());
probe.get(
  '/cast',
  asyncHandler(async () => {
    throw new mongoose.Error.CastError('ObjectId', 'abc', '_id');
  })
);
probe.get(
  '/crash',
  asyncHandler(async () => {
    throw new Error('secret internal detail');
  })
);
probe.post('/validate', validate(z.object({ title: z.string() })), (req, res) =>
  res.json({ success: true })
);
probe.use(errorHandler);

const servers = [];
let appUrl;
let probeUrl;

const listen = (handler) =>
  new Promise((resolve) => {
    const server = handler.listen(0, () => resolve(`http://127.0.0.1:${server.address().port}`));
    servers.push(server);
  });

before(async () => {
  appUrl = await listen(app);
  probeUrl = await listen(probe);
});
after(() => servers.forEach((server) => server.close()));

const startServer = (overrides) =>
  spawnSync(process.execPath, ['src/server.js'], {
    cwd: root,
    env: { ...process.env, ...overrides },
    encoding: 'utf8',
    timeout: 20000,
  });

test('startup exits and names every missing variable', () => {
  const run = startServer({ MONGO_URI: '', NODE_ENV: '', FRONTEND_URL: '' });
  assert.equal(run.status, 1);
  assert.match(run.stderr, /Missing required environment variables: MONGO_URI, NODE_ENV, FRONTEND_URL/);
});

test('startup rejects an invalid value without printing it', () => {
  const run = startServer({ FRONTEND_URL: 'not-a-url' });
  assert.equal(run.status, 1);
  assert.match(run.stderr, /Invalid environment variables: FRONTEND_URL/);
  assert.doesNotMatch(run.stderr, /not-a-url/);
});

test('production rejects a localhost or wildcard frontend', () => {
  for (const FRONTEND_URL of ['http://localhost:5173', 'http://127.0.0.1:3000', 'https://*.example.com']) {
    const run = startServer({ FRONTEND_URL });
    assert.equal(run.status, 1, FRONTEND_URL);
    assert.match(run.stderr, /Invalid environment variables: FRONTEND_URL/);
  }
});

test('GET /api/health answers and sends the CORS origin', async () => {
  const res = await fetch(`${appUrl}/api/health`);
  const body = await res.json();
  assert.equal(res.status, 200);
  assert.equal(body.success, true);
  assert.equal(body.data.status, 'ok');
  assert.equal(res.headers.get('access-control-allow-origin'), 'https://helpdesk.example.com');
});

test('unknown route returns 404 in the error shape', async () => {
  const res = await fetch(`${appUrl}/api/nope`);
  assert.equal(res.status, 404);
  assert.deepEqual(await res.json(), { success: false, message: 'Route not found' });
});

test('malformed JSON returns 400', async () => {
  const res = await fetch(`${appUrl}/api/health`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{bad',
  });
  assert.equal(res.status, 400);
  assert.equal((await res.json()).errors[0].field, 'body');
});

test('CastError returns 400', async () => {
  const res = await fetch(`${probeUrl}/cast`);
  assert.equal(res.status, 400);
  assert.deepEqual(await res.json(), {
    success: false,
    message: 'Validation failed',
    errors: [{ field: '_id', message: 'Invalid _id' }],
  });
});

test('unexpected error returns a generic 500 with no stack or detail', async () => {
  const res = await fetch(`${probeUrl}/crash`);
  assert.equal(res.status, 500);
  assert.deepEqual(await res.json(), { success: false, message: 'Something went wrong' });
});

test('Zod validation failure lists the field', async () => {
  const res = await fetch(`${probeUrl}/validate`, { method: 'POST' });
  const body = await res.json();
  assert.equal(res.status, 400);
  assert.equal(body.success, false);
  assert.equal(body.errors[0].field, 'title');
});
