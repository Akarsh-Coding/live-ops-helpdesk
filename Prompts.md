# AI usage log

Tool: AI coding assistant

## 2026-12-23: Repo setup and structure

**Prompt**

> Set up a new Node.js/Express backend for "Live Ops Helpdesk", a real-time collaborative support-ticket system with ticket locking. Never mention any client, company, person or city name anywhere. Install `express`, `socket.io`, `mongoose`, `dotenv`, `cors`, `zod`, `morgan` and `nodemon` (dev). Structure: `src/config` (db, env validation), `src/models`, `src/controllers`, `src/routes`, `src/validators`, `src/middleware` (async handler, validate, error handler), `src/services` (for `lockStore.js`), `src/sockets` (`index.js` plus one handler file per concern), `src/utils` (a small logger that is silent in production) and `scripts/`. Split `src/app.js` (Express only) from `src/server.js` (wraps the app in `http.createServer`, attaches Socket.io, and calls `server.listen`, not `app.listen`). Add `.env.example` (`MONGO_URI`, `PORT`, `NODE_ENV`, `FRONTEND_URL`), put `.env` in `.gitignore` before the first commit, add a startup check that exits naming any missing variable, and add `GET /api/health`. Use the `{ success: false, message, errors? }` error shape, with `CastError` returning 400 and no stack traces in production. Listen on `process.env.PORT || 5000`. No ticket or socket logic yet.

**Outcome**

- The structure above, with `src/app.js` and `src/server.js` split. The three socket handler files are empty placeholders.
- `MONGO_URI`, `NODE_ENV` and `FRONTEND_URL` are required. `PORT` is optional and defaults to 5000.
- Stack traces are never sent to the client in any environment. Startup failures print even in production.
- `npm test` passes 8 checks: missing and invalid variables, health, CORS origin, 404, bad JSON, `CastError`, generic 500 and Zod errors.
- `server.js` was started with the database connection stubbed: health and the Socket.io handshake answered. A later run against the real database reported `database: connected` from `/api/health`.

## 2026-12-23: Ticket model, seed and read endpoints

**Prompt**

> Add a Ticket Mongoose model: ticketNumber (unique number), title, customerName, description, status (open / in_progress / resolved), priority (low / medium / high) and resolution (string, default empty), with timestamps. Do NOT add any lock fields, because locks live only in server memory. Write scripts/seed.js that inserts about 30 realistic freight-support tickets numbered from 101 (so #105 exists), requires a --yes flag before deleting existing tickets, and prints the database host (never the credentials). Add GET /api/tickets (sorted newest first, .lean()) and GET /api/tickets/:id with isValidObjectId returning 400 and a missing ticket returning 404. No other endpoints yet.

**Outcome**

- `src/models/Ticket.js` with a unique index on `ticketNumber` and an index for the newest-first sort. No lock fields.
- `scripts/seed.js` with 30 tickets (101 to 130) in `scripts/ticketData.js`. `customerName` holds anonymous account labels, not real names. Creation times are spread three hours apart so newest-first has a defined order.
- `GET /api/tickets` and `GET /api/tickets/:id`, using a `validateId` middleware.
- `npm test` passes 14 checks without a database.
- Against the real database: 30 tickets inserted, a second run without `--yes` changed nothing, `--yes` replaced them, the list came back 130 to 101, ticket 105 was fetched by id, bad ids returned 400, an unknown id 404, and a duplicate number was rejected.
- A first version of the test used the deprecated `validateSync()`; it now uses `validate()`.

## 2026-12-23: Socket.io server, CORS and join_dashboard

**Prompt**

> In server.js, attach Socket.io to the HTTP server with its own CORS config: in production allow only process.env.FRONTEND_URL (no trailing slash, no wildcard, no localhost), and in development also allow http://localhost:5173. Set pingInterval: 10000 and pingTimeout: 5000, with a comment explaining that this controls how fast a silently dropped connection is detected. In src/sockets/index.js, handle io.on("connection") and register handlers from separate files. Implement join_dashboard with a payload of { agentName }, validated with Zod (trimmed, 1-40 characters). Store the name on socket.data.agentName (the server must never trust an agent name sent in later events), join the socket to a dashboard room, call the ack with { ok: true }, and immediately send that socket a lock_snapshot event containing all current locks (an empty array for now), so late joiners see locks that already exist. Invalid payloads get { ok: false, message } in the ack and don't crash the server. Log connect and disconnect with the socket id via the logger, never console.log.

**Outcome**

- Options in `src/config/socket.js`, used by `server.js`. `join_dashboard` in `src/sockets/dashboardHandler.js`, its schema in `src/validators/socketValidators.js`, and an empty `src/services/lockStore.js` for the snapshot.
- The `cors` option only covers HTTP long-polling, so an `allowRequest` origin check was added for WebSocket handshakes. Requests with no `Origin` header (non-browser clients) are allowed.
- Startup now rejects a localhost or wildcard `FRONTEND_URL` in production.
- Fixed during testing: the new production check ran on unparseable URLs too and crashed with a stack trace.
- `socket.io-client` added as a dev dependency for tests. `npm test` passes 23 checks.
- On the real server: join and empty snapshot worked, another origin was refused, and a silent socket was dropped after 15.0s (`ping timeout`).
- Not tried: a browser frontend or a deployed (WSS) setup.
