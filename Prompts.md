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

## 2026-12-23: In-memory lock store, lock_ticket and unlock_ticket

**Prompt**

> Create src/services/lockStore.js, backed by a Map of ticketId to { socketId, agentName, lockedAt }, with synchronous functions: lock(ticketId, socketId, agentName) returns { ok: true, lock } or { ok: false, code: "ALREADY_LOCKED", lockedBy } (locking a ticket you already hold is idempotent); unlock(ticketId, socketId) returns { ok: true }, or NOT_LOCKED, or NOT_HOLDER when someone else holds it; releaseAllBySocket(socketId) returns the array of ticket ids it removed; and getAll(). Add a comment explaining why a check-then-set is safe here: Node runs one handler at a time, so there must be NO await between the check and the set. Then add the lock_ticket and unlock_ticket events in src/sockets, validating { ticketId } with Zod (a 24-character hex ObjectId string), and rejecting both events from sockets that haven't called join_dashboard. lock_ticket: on success, io.emit("ticket_locked", { ticketId, lockedBy, lockedAt }) and ack { ok: true }. If already locked, ack { ok: false, code, lockedBy } and broadcast nothing. unlock_ticket: only the holder may unlock. On success, io.emit("ticket_unlocked", { ticketId, reason: "released" }). A non-holder gets { ok: false, code: "NOT_HOLDER" }. Take the agent name from socket.data, never from the payload. Update the lock_snapshot from Part 3 to return lockStore.getAll().

**Outcome**

- `src/services/lockStore.js` and `src/sockets/lockHandler.js`. The shared ack handling moved to `src/sockets/withAck.js`.
- `getAll()` returns `{ ticketId, lockedBy, lockedAt }`, the same shape as `ticket_locked`, without socket ids.
- Added codes `NOT_JOINED` and `INVALID_PAYLOAD`. Ticket ids are lowercased so one ticket is always one key.
- The ack is sent before the broadcast.
- `npm test` passes 33 checks, including five agents requesting one ticket at once (one winner).
- On the real server two agents locked, were refused and unlocked ticket 105 as described.
- Not done yet: `releaseAllBySocket` is not called on disconnect, so a disconnected holder's lock stays until restart.

## 2026-12-23: Ghost disconnect handler

**Prompt**

> Inside the connection handler, add socket.on("disconnect", (reason) => { ... }). It calls lockStore.releaseAllBySocket(socket.id), and for every ticket released it runs io.emit("ticket_unlocked", { ticketId, reason: "agent_disconnected" }). It must never touch locks held by other sockets, which happens naturally because the release is keyed on socket.id. Handle the case where a socket held no locks (do nothing, emit nothing). Add comments explaining: a closed tab is detected almost immediately, while a dropped Wi-Fi connection takes up to pingInterval + pingTimeout (about 15 seconds with my settings); and a reconnecting agent gets a NEW socket.id, so their old locks are already gone and the client must call join_dashboard again. Log how many locks were released and why.

**Outcome**

- `src/sockets/disconnectHandler.js`, with the comments and one log line giving the reason and the number of locks released.
- One comment differs from the prompt: old locks are not always gone by the time an agent reconnects. After a network change they can remain until the ping timeout.
- `npm test` passes 36 checks, including a silent connection released by the ping timeout.
- On the real server: a killed client process was released in under 10 ms, a silent connection after 15.01s, and another agent's lock was left in place each time.
- Not tried: closing a real browser tab, or unplugging a real network.

## 2026-12-23: Automated concurrency test

**Prompt**

> Write scripts/socket-test.js using socket.io-client and Node's built-in node:test runner, with the server URL from an environment variable (default http://localhost:5000), and add an npm run test:socket script. Use ticket ids that are just valid-looking ObjectId strings. Cases: (1) agent A joins and locks a ticket, and agent B receives ticket_locked with the right lockedBy; (2) B tries to lock the same ticket, gets ALREADY_LOCKED, and A's lock is unchanged; (3) race: 20 clients join and call lock_ticket for the same ticket at the same moment with Promise.all, and exactly one succeeds; (4) B cannot unlock A's ticket (NOT_HOLDER); (5) A unlocks, B receives ticket_unlocked, and B can now lock it; (6) ghost disconnect: A locks, then A's socket is closed abruptly with socket.io.engine.close() (not a clean emit), and B receives ticket_unlocked with reason: "agent_disconnected" within 3 seconds; (7) a late joiner receives a lock_snapshot containing the existing lock; (8) a socket that never joined is rejected, and a malformed payload gets ok: false without crashing the server. Print a clear pass or fail per test, and close every client at the end so the process exits.

**Outcome**

- `scripts/socket-test.js`, run with `npm run test:socket` against a running server. The variable is `SOCKET_URL`. Each case uses fresh random ids and its own clients.
- All 8 cases passed against the local server on port 5000, three runs in a row.
- Against deliberately broken servers it failed as it should: 6 cases when anyone could take a lock, and case 6 when ghost locks were not released. With no server it failed with a "cannot connect" message and exited.
- Not tried: a deployed server.

## 2026-12-24: Save, create and server-side lock check

**Prompt**

> Add PATCH /api/tickets/:id (fields resolution and status, validated with strict Zod, with lastUpdated handled by timestamps) and POST /api/tickets (creates a ticket with the next ticketNumber). The PATCH request must include the caller's socketId in the body. Before updating, ask the lock store who holds the ticket. If it's locked by a different socket, return 423 Locked with { success: false, message: "Ticket is locked by [agentName]" }. If nobody, or someone else, holds it for the caller, return 409 with "Acquire the lock before editing". Only the holder's socket may save. Give controllers access to io through app.set("io", io) or dependency injection. After a successful PATCH, io.emit("ticket_updated", ticket), and after a successful POST, io.emit("ticket_created", ticket). Do not unlock on the server when saving, because the client emits unlock_ticket itself, as the spec says. Keep controllers thin.

**Outcome**

- `requireTicketLock` middleware, `ticketService` and `ticketValidators`; `io` is passed with `app.set`.
- The prompt's 423 and 409 rules overlap. Implemented as: held by another socket is 423, not held at all is 409.
- "lastUpdated" is the model's `updatedAt`.
- Creates are queued so simultaneous requests get different numbers, with a retry on a duplicate.
- Added length limits: title 150, customerName 100, description and resolution 2000.
- `npm test` passes 44 checks.
- On the real server, using temporary tickets that were deleted afterwards: ten creates at once gave 131 to 140; saving returned 409, then 423, then 200 for the holder; the lock stayed; both broadcasts arrived. `npm run test:socket` still passed 8 of 8.
- Known limit: the lock is checked just before the write. If it is lost while the write is in progress, that write still lands.

## 2026-12-24: Lean demo client

**Prompt**

> Build a bare-bones React/Vite client (live-ops-helpdesk-client) whose only purpose is to demo my server. Read VITE_API_URL from the environment, never hardcoded localhost. Create the Socket.io client in a way that avoids duplicate connections under React 18 StrictMode (useEffect cleanup that calls socket.disconnect()). On load, ask for an agent name and store it in sessionStorage (not localStorage, so two windows in one browser can use different names), then emit join_dashboard. Fetch tickets from GET /api/tickets, and listen for lock_snapshot, ticket_locked, ticket_unlocked, ticket_created and ticket_updated, with no setInterval polling anywhere. For each ticket row: if it is locked by someone else, show a gray row, a 🔒 icon, the text "Locked by [Agent Name]", and a disabled Edit button. Clicking Edit emits lock_ticket with an ack, and opens a simple edit panel only if ok is true, otherwise showing the rejection. Save sends PATCH with socketId, then emits unlock_ticket. Close emits unlock_ticket. On disconnect and connect_error, show a red banner "Connection Lost: Reconnecting..." and disable Edit buttons. On connect, re-emit join_dashboard and refetch the ticket list. Show a small "Connected as [name]" indicator. Plain CSS only, no component libraries. Never use native alert().

**Outcome**

- Client in `live-ops-helpdesk-client`, its own repository.
- While one edit panel is open, the other Edit buttons are disabled. If the connection drops, the panel keeps the typed text but Save is disabled.
- Checked in two browser tabs: one socket per tab under StrictMode, a new ticket appeared in both, the other tab showed the gray locked row, a save updated both, closing a tab released its lock, and stopping the server showed the banner until it rejoined. A temporary ticket used for this was deleted.

## 2026-12-24: README

**Prompt**

> write a readme for all the work till now and donot menstion for next steps

**Outcome**

- `README.md` here covers the server and the demo client. The client has its own short README. Neither has a next-steps section.
