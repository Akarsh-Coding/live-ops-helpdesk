const { ticketLockSchema } = require('../validators/socketValidators');
const lockStore = require('../services/lockStore');
const withAck = require('./withAck');

// Each handler is synchronous from the lock store call to the broadcast.
const registerLockHandlers = (io, socket) => {
  // Both events need a joined socket and a valid { ticketId }.
  const onTicketEvent = (event, handler) => {
    socket.on(
      event,
      withAck((payload, ack) => {
        if (!socket.data.agentName) {
          return ack({ ok: false, code: 'NOT_JOINED', message: 'Call join_dashboard first' });
        }
        const result = ticketLockSchema.safeParse(payload);
        if (!result.success) {
          return ack({
            ok: false,
            code: 'INVALID_PAYLOAD',
            message: result.error.issues[0].message,
          });
        }
        return handler(result.data.ticketId, ack);
      })
    );
  };

  onTicketEvent('lock_ticket', (ticketId, ack) => {
    const result = lockStore.lock(ticketId, socket.id, socket.data.agentName);
    if (!result.ok) return ack(result);

    const { agentName, lockedAt } = result.lock;
    // Ack first, so the holder knows the lock is theirs before the broadcast.
    ack({ ok: true });
    return io.emit('ticket_locked', { ticketId, lockedBy: agentName, lockedAt });
  });

  onTicketEvent('unlock_ticket', (ticketId, ack) => {
    const result = lockStore.unlock(ticketId, socket.id);
    if (!result.ok) return ack(result);

    ack({ ok: true });
    return io.emit('ticket_unlocked', { ticketId, reason: 'released' });
  });
};

module.exports = registerLockHandlers;
