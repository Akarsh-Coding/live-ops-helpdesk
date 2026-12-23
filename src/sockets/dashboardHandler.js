const { joinDashboardSchema } = require('../validators/socketValidators');
const lockStore = require('../services/lockStore');
const { DASHBOARD_ROOM } = require('./rooms');

const registerDashboardHandlers = (io, socket) => {
  socket.on('join_dashboard', (...args) => {
    // The client controls the arguments: the ack is whichever last one is a
    // function, and it may be absent.
    const ack = typeof args.at(-1) === 'function' ? args.pop() : () => {};

    const result = joinDashboardSchema.safeParse(args[0]);
    if (!result.success) {
      return ack({ ok: false, message: result.error.issues[0].message });
    }

    // Later events read the name from here, never from their own payload.
    socket.data.agentName = result.data.agentName;
    socket.join(DASHBOARD_ROOM);
    ack({ ok: true });
    // Only to this socket, so a late joiner sees locks that already exist.
    return socket.emit('lock_snapshot', lockStore.getAll());
  });
};

module.exports = registerDashboardHandlers;
