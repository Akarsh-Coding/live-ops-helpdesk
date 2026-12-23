const { Router } = require('express');
const { listTickets, getTicket } = require('../controllers/ticketController');
const validateId = require('../middleware/validateId');

const router = Router();

router.get('/', listTickets);
router.get('/:id', validateId, getTicket);

module.exports = router;
