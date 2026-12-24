const { Router } = require('express');
const controller = require('../controllers/ticketController');
const validate = require('../middleware/validate');
const validateId = require('../middleware/validateId');
const requireTicketLock = require('../middleware/requireTicketLock');
const { createTicketSchema, updateTicketSchema } = require('../validators/ticketValidators');

const router = Router();

router.get('/', controller.listTickets);
router.post('/', validate(createTicketSchema), controller.createTicket);
router.get('/:id', validateId, controller.getTicket);
router.patch(
  '/:id',
  validateId,
  validate(updateTicketSchema),
  requireTicketLock,
  controller.updateTicket
);

module.exports = router;
