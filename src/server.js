const env = require('./config/env'); // first: loads and checks .env
const http = require('http');
const { Server } = require('socket.io');
const app = require('./app');
const connectDB = require('./config/db');
const { socketOptions } = require('./config/socket');
const registerSocketHandlers = require('./sockets');
const logger = require('./utils/logger');

// console.error, not the logger: a failed start must be visible in production.
const fail = (err) => {
  // Hide any user:password that a driver message might repeat.
  const message = String(err.message).replace(/\/\/[^/\s]*@/g, '//***@');
  console.error(`Failed to start: ${message}`);
  process.exit(1);
};

const start = async () => {
  await connectDB(env.mongoUri);
  logger.info('MongoDB connected');

  const server = http.createServer(app);
  const io = new Server(server, socketOptions(env));
  registerSocketHandlers(io);
  app.set('io', io); // for the controllers that broadcast changes

  server.on('error', fail);
  server.listen(env.port, () => {
    logger.info(`Server listening on port ${server.address().port}`);
  });
};

start().catch(fail);
