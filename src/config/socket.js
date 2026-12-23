// Socket.io options. WebSocket CORS is configured here, separately from Express.
const DEV_ORIGIN = 'http://localhost:5173';

// env.js has already reduced FRONTEND_URL to a bare origin (no trailing slash)
// and, in production, rejected localhost and wildcards.
const allowedOrigins = ({ frontendUrl, nodeEnv }) =>
  nodeEnv === 'development' ? [...new Set([frontendUrl, DEV_ORIGIN])] : [frontendUrl];

const socketOptions = (env) => {
  const origins = allowedOrigins(env);

  return {
    // CORS headers cover only HTTP long-polling.
    cors: { origin: origins, methods: ['GET', 'POST'] },
    // Browsers do not apply CORS to WebSocket, so the Origin header is checked
    // on every handshake too. Non-browser clients send no Origin.
    allowRequest: (req, callback) => {
      const { origin } = req.headers;
      callback(null, !origin || origins.includes(origin));
    },
    // These decide how fast a silently dropped connection (unplugged laptop,
    // lost Wi-Fi) is detected. The server pings every 10s and waits 5s for the
    // answer, so a dead socket is disconnected within about 15s. A closed tab
    // does not wait for this: it disconnects straight away.
    pingInterval: 10000,
    pingTimeout: 5000,
  };
};

module.exports = { allowedOrigins, socketOptions };
