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

module.exports = { joinDashboardSchema };
