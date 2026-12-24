const Ticket = require('../models/Ticket');

const FIRST_NUMBER = 101;
const ATTEMPTS = 3;

const insertWithNextNumber = async (data, attempt = 1) => {
  const last = await Ticket.findOne().sort({ ticketNumber: -1 }).select('ticketNumber').lean();
  try {
    const ticket = await Ticket.create({
      ...data,
      ticketNumber: last ? last.ticketNumber + 1 : FIRST_NUMBER,
    });
    return ticket.toObject();
  } catch (err) {
    // Something else (such as the seed script) took the number: try the next.
    if (err.code === 11000 && attempt < ATTEMPTS) return insertWithNextNumber(data, attempt + 1);
    throw err;
  }
};

// Creates run one after another, so simultaneous requests cannot read the same
// highest number. The server is a single instance (the locks require it too).
let queue = Promise.resolve();

const createTicket = (data) => {
  const created = queue.then(() => insertWithNextNumber(data));
  queue = created.catch(() => {});
  return created;
};

// updatedAt is set by the schema's timestamps.
const updateTicket = (id, changes) =>
  Ticket.findByIdAndUpdate(id, changes, { returnDocument: 'after', runValidators: true }).lean();

module.exports = { createTicket, updateTicket };
