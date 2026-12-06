const express = require('express');
const router = express.Router();
const { submitVerification, reviewVerification } = require('../controllers/verificationController');
const { protect, authorize } = require('../middleware/authMiddleware');

router.post('/', protect, authorize('worker', 'driver'), submitVerification);
router.post('/:userId/review', protect, authorize('admin'), reviewVerification);

module.exports = router;