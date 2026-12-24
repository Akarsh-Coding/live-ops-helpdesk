const Ticket = require('../models/Ticket');
const ticketService = require('../services/ticketService');
const asyncHandler = require('../middleware/asyncHandler');

const notFound = (res) => res.status(404).json({ success: false, message: 'Ticket not found' });

const listTickets = asyncHandler(async (req, res) => {
  const tickets = await Ticket.find().sort({ createdAt: -1, ticketNumber: -1 }).lean();
  res.json({ success: true, data: tickets });
});

const getTicket = asyncHandler(async (req, res) => {
  const ticket = await Ticket.findById(req.params.id).lean();
  if (!ticket) return notFound(res);
  return res.json({ success: true, data: ticket });
});

const createTicket = asyncHandler(async (req, res) => {
  const ticket = await ticketService.createTicket(res.locals.body);
  req.app.get('io').emit('ticket_created', ticket);
  res.status(201).json({ success: true, data: ticket });
});

// The lock is not released here: the client emits unlock_ticket itself.
const updateTicket = asyncHandler(async (req, res) => {
  const { socketId, ...changes } = res.locals.body;
  const ticket = await ticketService.updateTicket(req.params.id, changes);
  if (!ticket) return notFound(res);
  req.app.get('io').emit('ticket_updated', ticket);
  return res.json({ success: true, data: ticket });
});

module.exports = { listTickets, getTicket, createTicket, updateTicket };
