// Releasing a socket's locks on disconnect is not implemented yet.
const logger = require('../utils/logger');

const registerDisconnectHandler = (io, socket) => {
  socket.on('disconnect', (reason) => {
    logger.info(`Socket disconnected: ${socket.id} (${reason})`);
  });
};

module.exports = registerDisconnectHandler;
