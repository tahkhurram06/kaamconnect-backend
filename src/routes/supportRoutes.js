const express = require('express');
const router = express.Router();
const { createComplaint, updateComplaint, submitContact ,getMyComplaints} = require('../controllers/supportController');
const { protect, authorize } = require('../middleware/authMiddleware');

router.get('/complaints/mine', protect, getMyComplaints);
router.post('/complaints', protect, createComplaint);
router.patch('/complaints/:id', protect, authorize('admin'), updateComplaint);
router.post('/contact', submitContact);

module.exports = router;