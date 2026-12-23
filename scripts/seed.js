// Usage: node scripts/seed.js [--yes]
// --yes is required to delete and replace existing tickets.
const env = require('../src/config/env');
const mongoose = require('mongoose');
const connectDB = require('../src/config/db');
const Ticket = require('../src/models/Ticket');
const buildTickets = require('./ticketData');

const seed = async () => {
  await connectDB(env.mongoUri);
  // Host and database name only, never the connection string.
  const { host, name } = mongoose.connection;
  console.log(`Database host: ${host} (database: ${name})`);

  const existing = await Ticket.countDocuments();
  if (existing > 0) {
    if (!process.argv.includes('--yes')) {
      console.error(`${existing} tickets already exist. Nothing changed.`);
      console.error('Run again with --yes to delete and replace them.');
      process.exitCode = 1;
      return;
    }
    const { deletedCount } = await Ticket.deleteMany({});
    console.log(`Deleted ${deletedCount} tickets`);
  }

  await Ticket.init(); // wait for the unique index before inserting
  const inserted = await Ticket.insertMany(buildTickets());
  console.log(`Inserted ${inserted.length} tickets`);
};

seed()
  .catch((err) => {
    console.error(`Seed failed: ${err.message.replace(/\/\/[^/\s]*@/g, '//***@')}`);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
