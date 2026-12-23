const { Server } = require('socket.io');
const registerDashboardHandlers = require('./dashboardHandler');
const registerLockHandlers = require('./lockHandler');
const registerDisconnectHandler = require('./disconnectHandler');

const attachSockets = (httpServer, { origin }) => {
  const io = new Server(httpServer, { cors: { origin } });

  io.on('connection', (socket) => {
    registerDashboardHandlers(io, socket);
    registerLockHandlers(io, socket);
    registerDisconnectHandler(io, socket);
  });

  return io;
};

module.exports = attachSockets;
