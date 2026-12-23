const logger = require('../utils/logger');
const registerDashboardHandlers = require('./dashboardHandler');
const registerLockHandlers = require('./lockHandler');
const registerDisconnectHandler = require('./disconnectHandler');

const registerSocketHandlers = (io) => {
  io.on('connection', (socket) => {
    logger.info(`Socket connected: ${socket.id}`);
    registerDashboardHandlers(io, socket);
    registerLockHandlers(io, socket);
    registerDisconnectHandler(io, socket);
  });
};

module.exports = registerSocketHandlers;
