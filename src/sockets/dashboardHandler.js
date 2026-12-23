const { joinDashboardSchema } = require('../validators/socketValidators');
const lockStore = require('../services/lockStore');
const { DASHBOARD_ROOM } = require('./rooms');
const withAck = require('./withAck');

const registerDashboardHandlers = (io, socket) => {
  socket.on(
    'join_dashboard',
    withAck((payload, ack) => {
      const result = joinDashboardSchema.safeParse(payload);
      if (!result.success) {
        return ack({ ok: false, message: result.error.issues[0].message });
      }

      // Later events read the name from here, never from their own payload.
      socket.data.agentName = result.data.agentName;
      socket.join(DASHBOARD_ROOM);
      ack({ ok: true });
      // Only to this socket, so a late joiner sees locks that already exist.
      return socket.emit('lock_snapshot', lockStore.getAll());
    })
  );
};

module.exports = registerDashboardHandlers;
