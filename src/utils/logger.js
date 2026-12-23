// Console logger that prints nothing in production.
const write =
  (method) =>
  (...args) => {
    if (process.env.NODE_ENV !== 'production') console[method](...args);
  };

module.exports = {
  info: write('log'),
  warn: write('warn'),
  error: write('error'),
};
