const { z } = require('zod');

const joinDashboardSchema = z.object(
  {
    agentName: z
      .string({ error: 'agentName is required and must be a string' })
      .trim()
      .min(1, 'agentName is required')
      .max(40, 'agentName must be 40 characters or fewer'),
  },
  { error: 'Payload must be an object with agentName' }
);

const ticketLockSchema = z.object(
  {
    ticketId: z
      .string({ error: 'ticketId is required and must be a string' })
      .regex(/^[0-9a-f]{24}$/i, 'ticketId must be a 24 character hex id')
      // One ticket must be one Map key, whatever case the client sends.
      .toLowerCase(),
  },
  { error: 'Payload must be an object with ticketId' }
);

module.exports = { joinDashboardSchema, ticketLockSchema };
