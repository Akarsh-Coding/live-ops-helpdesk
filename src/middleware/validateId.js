const mongoose = require('mongoose');

const validateId = (req, res, next) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(400).json({
      success: false,
      message: 'Validation failed',
      errors: [{ field: 'id', message: 'Not a valid ticket id' }],
    });
  }
  return next();
};

module.exports = validateId;
