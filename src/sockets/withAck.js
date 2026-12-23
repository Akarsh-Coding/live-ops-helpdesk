// The client controls the arguments of an event: the ack is the last one if it
// is a function, and both the payload and the ack may be absent.
const withAck =
  (handler) =>
  (...args) => {
    const ack = typeof args.at(-1) === 'function' ? args.pop() : () => {};
    return handler(args[0], ack);
  };

module.exports = withAck;
