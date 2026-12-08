const express = require('express');
const rateLimit = require('express-rate-limit');
const router = express.Router();
const { createComplaint, updateComplaint, submitContact ,getMyComplaints} = require('../controllers/supportController');
const { protect, authorize } = require('../middleware/authMiddleware');

// public, unauthenticated form — limits it being used to spam an inbox or flood the DB
const contactLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many messages sent. Please try again in a few minutes.' },
});

router.get('/complaints/mine', protect, getMyComplaints);
router.post('/complaints', protect, createComplaint);
router.patch('/complaints/:id', protect, authorize('admin'), updateComplaint);
router.post('/contact', contactLimiter, submitContact);

module.exports = router;