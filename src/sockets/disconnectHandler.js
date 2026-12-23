// "Ghost" locks: an agent who vanishes never sends unlock_ticket, so the server
// releases their locks itself.
//
// How soon "disconnect" fires depends on how the agent left:
// - A closed tab closes the connection, so it is detected almost immediately.
// - A dropped Wi-Fi connection closes nothing. It is noticed only when a ping
//   goes unanswered, up to pingInterval + pingTimeout (about 15 seconds with the
//   settings in config/socket.js).
//
// A reconnecting agent is a new socket with a NEW socket.id and never inherits
// the old locks. Those are released when the old socket is found to be dead,
// which after a network change can be a few seconds AFTER the agent is back, so
// their own old lock may still show for a moment. The client must call
// join_dashboard again and rebuild its lock state from lock_snapshot.
const lockStore = require('../services/lockStore');
const logger = require('../utils/logger');

const registerDisconnectHandler = (io, socket) => {
  socket.on('disconnect', (reason) => {
    // Keyed on socket.id, so other sockets' locks are never touched.
    const released = lockStore.releaseAllBySocket(socket.id);
    for (const ticketId of released) {
      io.emit('ticket_unlocked', { ticketId, reason: 'agent_disconnected' });
    }
    logger.info(
      `Socket disconnected: ${socket.id} (${reason}), released ${released.length} lock(s)`
    );
  });
};

module.exports = registerDisconnectHandler;
