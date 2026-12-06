const express = require('express');
const router = express.Router();
const { updateItem, reportDamage, getDamagedItems } = require('../controllers/itemController');
const { protect, authorize } = require('../middleware/authMiddleware');

router.get('/damage', protect, authorize('admin'), getDamagedItems);
router.patch('/:id', protect, updateItem);
router.post('/:id/damage', protect, reportDamage);

module.exports = router;