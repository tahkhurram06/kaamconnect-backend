const express = require('express');
const router = express.Router();
const { updateUser, toggleBlock, addAddress, removeAddress, getMyNotifications, deleteMyAccount } = require('../controllers/userController');
const { protect, authorize } = require('../middleware/authMiddleware');

router.get('/me/notifications', protect, getMyNotifications);
router.delete('/me', protect, deleteMyAccount);
router.patch('/:id', protect, updateUser);
router.post('/:id/block', protect, authorize('admin'), toggleBlock);
router.post('/me/addresses', protect, addAddress);
router.delete('/me/addresses/:addressId', protect, removeAddress);

module.exports = router;