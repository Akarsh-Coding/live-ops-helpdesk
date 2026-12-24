# Live Ops Helpdesk

A real-time, collaborative support-ticket system. When one agent opens a ticket
to edit it, it is locked for everyone else, instantly and without page refreshes,
so two agents cannot overwrite each other's work.

- **Server** (this folder): Node.js, Express 5, Socket.io 4, Mongoose 9, Zod 4
- **Demo client** (`live-ops-helpdesk-client`): React 18 and Vite

## Features

- Live ticket locking over WebSocket, with the server as the source of truth
- Automatic release of a vanished agent's locks ("ghost" disconnects)
- Late joiners receive all existing locks
- Saving is allowed only for the lock holder, checked on the server
- New and updated tickets appear on every screen without polling

## Setup

Requirements: Node.js 26 and a MongoDB database.

```powershell
npm install
```

```powershell
Copy-Item .env.example .env
```

Fill in `.env`:

| Variable | Required | Meaning |
|---|---|---|
| `MONGO_URI` | yes | MongoDB connection string |
| `NODE_ENV` | yes | `development`, `production` or `test` |
| `FRONTEND_URL` | yes | Origin of the frontend, used for CORS |
| `PORT` | no | Defaults to 5000 |

The server exits at startup naming any missing or invalid variable. Values are
never printed. `.env` is ignored by git.

Insert 30 sample tickets, numbered 101 to 130:

```powershell
node scripts/seed.js
```

If tickets already exist nothing changes. `node scripts/seed.js --yes` deletes
and replaces them.

Start the server:

```powershell
npm run dev
```

`npm start` runs it without the file watcher.

## REST API

| Method and path | Body | Responses |
|---|---|---|
| `GET /api/health` | | 200, with the database state |
| `GET /api/tickets` | | 200, newest first |
| `GET /api/tickets/:id` | | 200, 400 (bad id), 404 |
| `POST /api/tickets` | `title`, `customerName`, `description`, `priority?` | 201, 400 |
| `PATCH /api/tickets/:id` | `socketId`, `resolution?`, `status?` | 200, 400, 404, 409, 423 |

Success is `{ "success": true, "data": ... }`. Errors are
`{ "success": false, "message": "...", "errors": [...] }`, with no stack traces.

- Unknown fields are rejected. A save needs `resolution` or `status`.
- Limits: title 150 characters, customer name 100, description and resolution 2000.
- `423`: another socket holds the lock. The message names the holder.
- `409`: nobody holds the lock ("Acquire the lock before editing").
- Saving does not release the lock. The client emits `unlock_ticket` itself.

A ticket has `ticketNumber`, `title`, `customerName`, `description`, `status`
(`open`, `in_progress`, `resolved`), `priority` (`low`, `medium`, `high`),
`resolution` and timestamps. It has no lock fields.

## Socket events

### Client to server

Each takes an acknowledgement callback.

| Event | Payload | Acknowledgement |
|---|---|---|
| `join_dashboard` | `{ agentName }` (1 to 40 characters) | `{ ok: true }` or `{ ok: false, message }` |
| `lock_ticket` | `{ ticketId }` | `{ ok: true }` or `{ ok: false, code, lockedBy? }` |
| `unlock_ticket` | `{ ticketId }` | `{ ok: true }` or `{ ok: false, code }` |

Codes: `ALREADY_LOCKED`, `NOT_LOCKED`, `NOT_HOLDER`, `NOT_JOINED`,
`INVALID_PAYLOAD`. The agent name is taken only from `join_dashboard`.

### Server to client

| Event | Payload |
|---|---|
| `lock_snapshot` | `[{ ticketId, lockedBy, lockedAt }]`, sent to a socket when it joins |
| `ticket_locked` | `{ ticketId, lockedBy, lockedAt }` |
| `ticket_unlocked` | `{ ticketId, reason }`: `released` or `agent_disconnected` |
| `ticket_created` | the new ticket |
| `ticket_updated` | the saved ticket |

## How locking works

- Locks are held in memory, in a `Map` from ticket id to
  `{ socketId, agentName, lockedAt }`. A database call would be too slow.
- Node runs one handler at a time, and there is no `await` between checking for
  a lock and setting it, so two requests for one ticket cannot both win.
- When a socket disconnects, only the locks keyed to its `socket.id` are
  released.
- A closed tab is detected almost immediately. A dropped network connection is
  detected by the ping settings (every 10 s, 5 s to answer), in about 15 s.
- A reconnecting agent gets a new `socket.id` and must join again. After a
  network change, their old lock can stay listed until the old socket times out.

## CORS

Express and Socket.io are configured separately. In production only
`FRONTEND_URL` is allowed, and localhost or `*` stop the server at startup. In
development `http://localhost:5173` is also allowed for sockets. Because browsers
do not apply CORS to WebSocket, the `Origin` header is also checked on every
socket handshake.

## Tests

No server or database needed (44 checks):

```powershell
npm test
```

Two-client concurrency test (8 cases), with the server running:

```powershell
npm run test:socket
```

It covers a lock seen by a second agent, a refused second lock, 20 agents racing
for one ticket (exactly one wins), unlock rules, a ghost disconnect, a late
joiner and bad input. Set `SOCKET_URL` to test another server.

## Demo client

With the server running, in `live-ops-helpdesk-client`:

```powershell
npm install
```

```powershell
Copy-Item .env.example .env
```

```powershell
npm run dev
```

Open `http://localhost:5173` in two separate windows and join with two names. Do
not use "Duplicate tab", which copies the name. Keep `FRONTEND_URL` set to
`http://localhost:5173` while running locally.

A ticket locked by someone else shows as a gray row with a padlock, "Locked by
[name]" and a disabled Edit button. A red banner shows while the connection is
lost, and the client joins and reloads again on reconnect.

## Production settings

- Server: `NODE_ENV=production` and `FRONTEND_URL` set to the frontend's origin.
  The logger prints nothing in production, apart from startup failures.
- Client: set `VITE_API_URL` to the server's https address before building. The
  socket then uses WSS.

## Project structure

```
src/
  app.js            Express app
  server.js         HTTP server, Socket.io and startup
  config/           environment check, database, socket options
  models/           Ticket
  controllers/      health and tickets
  routes/
  validators/       Zod schemas for REST and socket payloads
  middleware/       async handler, validation, id check, lock check, errors
  services/         lock store, ticket service
  sockets/          connection setup and one handler file per concern
  utils/            logger
scripts/            seed script and tests
Prompts.md          log of AI use
```

## Known limits

- Locks are in one process's memory: the server must run as a single instance,
  and a restart clears all locks.
- There is no login. Anyone who can reach the server can join, lock and create
  tickets.
- Ticket existence is not checked when locking.
- The lock is checked just before a save is written. A lock lost during the
  write does not cancel it.
