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
