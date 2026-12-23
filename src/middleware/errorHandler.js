// Every error response is { success: false, message, errors? }.
// Stack traces are only ever logged, never sent to the client.
const mongoose = require('mongoose');
const logger = require('../utils/logger');

const notFound = (req, res) => {
  res.status(404).json({ success: false, message: 'Route not found' });
};

const validationFailed = (res, errors) =>
  res.status(400).json({ success: false, message: 'Validation failed', errors });

const errorHandler = (err, req, res, next) => {
  if (res.headersSent) return next(err);

  // A value could not be converted to the schema type, such as a bad ObjectId.
  if (err instanceof mongoose.Error.CastError) {
    return validationFailed(res, [{ field: err.path, message: `Invalid ${err.path}` }]);
  }
  if (err instanceof mongoose.Error.ValidationError) {
    return validationFailed(
      res,
      Object.values(err.errors).map((e) => ({ field: e.path, message: e.message }))
    );
  }
  if (err.type === 'entity.parse.failed') {
    return validationFailed(res, [
      { field: 'body', message: 'Request body is not valid JSON' },
    ]);
  }

  const status = err.status || 500;
  if (status >= 500) logger.error(err);
  return res.status(status).json({
    success: false,
    message: status >= 500 ? 'Something went wrong' : err.message,
  });
};

module.exports = { notFound, errorHandler };
