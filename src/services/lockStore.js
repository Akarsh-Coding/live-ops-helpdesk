// In-memory ticket locks: ticketId -> { socketId, agentName, lockedAt }.
// This is the source of truth; nothing about locks is stored in the database.
// It lives in one process, so the server must run as a single instance.
//
// Why check-then-set is safe: Node runs one event handler at a time, to
// completion. Two lock requests can never interleave between the get() and the
// set() below, as long as there is NO await between them. Adding one would let a
// second request pass the check before the first had set its lock. Keep every
// function here synchronous.
const locks = new Map();

const lock = (ticketId, socketId, agentName) => {
  const current = locks.get(ticketId);
  if (current && current.socketId !== socketId) {
    return { ok: false, code: 'ALREADY_LOCKED', lockedBy: current.agentName };
  }
  // Locking a ticket you already hold keeps the original lock.
  if (current) return { ok: true, lock: current };

  const entry = { socketId, agentName, lockedAt: new Date().toISOString() };
  locks.set(ticketId, entry);
  return { ok: true, lock: entry };
};

const unlock = (ticketId, socketId) => {
  const current = locks.get(ticketId);
  if (!current) return { ok: false, code: 'NOT_LOCKED' };
  if (current.socketId !== socketId) return { ok: false, code: 'NOT_HOLDER' };
  locks.delete(ticketId);
  return { ok: true };
};

// The current lock on a ticket, or undefined.
const get = (ticketId) => locks.get(ticketId);

const releaseAllBySocket = (socketId) => {
  const released = [];
  for (const [ticketId, entry] of locks) {
    if (entry.socketId === socketId) {
      locks.delete(ticketId);
      released.push(ticketId);
    }
  }
  return released;
};

// Same shape as the ticket_locked event, without socket ids.
const getAll = () =>
  Array.from(locks, ([ticketId, { agentName, lockedAt }]) => ({
    ticketId,
    lockedBy: agentName,
    lockedAt,
  }));

module.exports = { lock, unlock, get, releaseAllBySocket, getAll };
