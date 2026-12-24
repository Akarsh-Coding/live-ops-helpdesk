const mongoose = require('mongoose');

const STATUSES = ['open', 'in_progress', 'resolved'];
const PRIORITIES = ['low', 'medium', 'high'];

// No lock fields on purpose: locks live only in server memory.
const ticketSchema = new mongoose.Schema(
  {
    ticketNumber: {
      type: Number,
      required: true,
      unique: true,
      min: 1,
      validate: { validator: Number.isInteger, message: 'ticketNumber must be an integer' },
    },
    title: { type: String, required: true, trim: true },
    customerName: { type: String, required: true, trim: true },
    description: { type: String, required: true, trim: true },
    status: { type: String, enum: STATUSES, default: 'open' },
    priority: { type: String, enum: PRIORITIES, default: 'medium' },
    resolution: { type: String, default: '', trim: true },
  },
  { timestamps: true }
);

// Supports the newest-first ticket list.
ticketSchema.index({ createdAt: -1, ticketNumber: -1 });

module.exports = mongoose.model('Ticket', ticketSchema);
module.exports.STATUSES = STATUSES;
module.exports.PRIORITIES = PRIORITIES;
