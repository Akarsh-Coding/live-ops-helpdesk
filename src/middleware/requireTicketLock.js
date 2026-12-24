// Server-side lock check: without it the lock would only be a visual effect.
// Run after validateId and validate. It passes only when the body's socketId
// holds the lock. Socket ids are never broadcast, so only the holder knows it.
const lockStore = require('../services/lockStore');

const requireTicketLock = (req, res, next) => {
  const lock = lockStore.get(req.params.id.toLowerCase());

  if (!lock) {
    return res.status(409).json({ success: false, message: 'Acquire the lock before editing' });
  }
  if (lock.socketId !== res.locals.body.socketId) {
    return res.status(423).json({ success: false, message: `Ticket is locked by ${lock.agentName}` });
  }
  return next();
};

module.exports = requireTicketLock;
