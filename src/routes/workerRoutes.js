const express = require('express');
const router = express.Router();
const {
  createWorkerProfile,
  getMyWorkerProfile,
  updateMyWorkerProfile,
  getAllWorkers,
} = require('../controllers/workerController');
const { protect, authorize } = require('../middleware/authMiddleware');

router.post('/profile', protect, authorize('worker'), createWorkerProfile);
router.get('/profile/me', protect, authorize('worker'), getMyWorkerProfile);
router.put('/profile/me', protect, authorize('worker'), updateMyWorkerProfile);
router.get('/all', protect, getAllWorkers); // any logged-in user (customer/admin/worker) can browse

module.exports = router;