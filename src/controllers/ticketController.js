const Ticket = require('../models/Ticket');
const asyncHandler = require('../middleware/asyncHandler');

const listTickets = asyncHandler(async (req, res) => {
  const tickets = await Ticket.find().sort({ createdAt: -1, ticketNumber: -1 }).lean();
  res.json({ success: true, data: tickets });
});

const getTicket = asyncHandler(async (req, res) => {
  const ticket = await Ticket.findById(req.params.id).lean();
  if (!ticket) {
    return res.status(404).json({ success: false, message: 'Ticket not found' });
  }
  return res.json({ success: true, data: ticket });
});

module.exports = { listTickets, getTicket };
