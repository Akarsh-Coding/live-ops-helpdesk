const mongoose = require('mongoose');

const connectDB = async (uri) => {
  await mongoose.connect(uri);
  return mongoose.connection;
};

module.exports = connectDB;
