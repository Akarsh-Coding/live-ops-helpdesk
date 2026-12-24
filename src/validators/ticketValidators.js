const { z } = require('zod');
const { STATUSES, PRIORITIES } = require('../models/Ticket');

const requiredText = (field, max) =>
  z
    .string({ error: `${field} is required and must be a string` })
    .trim()
    .min(1, `${field} is required`)
    .max(max, `${field} must be ${max} characters or fewer`);

// Strict: ticketNumber, status and resolution are set by the server.
const createTicketSchema = z.strictObject({
  title: requiredText('title', 150),
  customerName: requiredText('customerName', 100),
  description: requiredText('description', 2000),
  priority: z.enum(PRIORITIES).optional(),
});

const updateTicketSchema = z
  .strictObject({
    // Proves the caller is the lock holder. It is never stored.
    socketId: z.string({ error: 'socketId is required' }).min(1, 'socketId is required'),
    resolution: z
      .string()
      .trim()
      .max(2000, 'resolution must be 2000 characters or fewer')
      .optional(),
    status: z.enum(STATUSES).optional(),
  })
  .refine((body) => body.resolution !== undefined || body.status !== undefined, {
    message: 'Provide resolution or status',
  });

module.exports = { createTicketSchema, updateTicketSchema };
