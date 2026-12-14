const prisma = require('../config/prisma');
const { isValidPhone } = require('../utils/phone');

// update own profile (or admin updating any user)
const updateUser = async (req, res) => {
  try {
    const { id } = req.params;

    // only the user themself or an admin can update
    if (req.user.id !== id && req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Not authorized to update this user' });
    }

    const { name, phone, address, gender, available, vehicleType, vehicleReg, vehicleCapacity, profileImage } = req.body;

    // WhatsApp job alerts go to this number, so a malformed one would silently
    // lose them
    if (phone && !isValidPhone(phone)) {
      return res.status(400).json({ message: 'Enter a valid Pakistani mobile number, e.g. 0300-1234567' });
    }

    if (profileImage !== undefined && profileImage !== null) {
      if (typeof profileImage !== "string" || !profileImage.startsWith("data:image/") || profileImage.length > 500_000) {
        return res.status(400).json({ message: "Invalid profile image" });
      }
    }

    const user = await prisma.user.update({
      where: { id },
      data: {
        ...(name !== undefined && { name }),
        ...(phone !== undefined && { phone }),
        ...(address !== undefined && { address }),
        ...(gender !== undefined && { gender }),
        ...(available !== undefined && { available }),
        ...(vehicleType !== undefined && { vehicleType }),
        ...(vehicleReg !== undefined && { vehicleReg }),
        ...(vehicleCapacity !== undefined && { vehicleCapacity }),
        ...(profileImage !== undefined && { profileImage }),
      },
      // keep the response shaped like auth's /me so the frontend's user object
      // never loses verification/savedAddresses just because it was refreshed here
      include: { savedAddresses: true, verification: true, reviewsAbout: true },
    });

    const { passwordHash, ...safeUser } = user;
    res.status(200).json({ message: 'User updated', user: safeUser });
  } catch (error) {
    res.status(500).json({ message: 'Server error' });
  }
};

// admin: block or unblock a user
const toggleBlock = async (req, res) => {
  try {
    const { id } = req.params;

    const existing = await prisma.user.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ message: 'User not found' });
    }

    const user = await prisma.user.update({
      where: { id },
      data: { blocked: !existing.blocked },
    });

    res.status(200).json({ message: user.blocked ? 'User blocked' : 'User unblocked', user: { id: user.id, blocked: user.blocked } });
  } catch (error) {
    res.status(500).json({ message: 'Server error' });
  }
};

// add a saved address for the logged-in user
const addAddress = async (req, res) => {
  try {
    const { label, address } = req.body;

    if (!label || !address) {
      return res.status(400).json({ message: 'label and address are required' });
    }

    const saved = await prisma.savedAddress.create({
      data: { userId: req.user.id, label, address },
    });

    res.status(201).json({ message: 'Address added', address: saved });
  } catch (error) {
    res.status(500).json({ message: 'Server error' });
  }
};

// remove a saved address
const removeAddress = async (req, res) => {
  try {
    const { addressId } = req.params;

    const existing = await prisma.savedAddress.findUnique({ where: { id: addressId } });
    if (!existing || existing.userId !== req.user.id) {
      return res.status(404).json({ message: 'Address not found' });
    }

    await prisma.savedAddress.delete({ where: { id: addressId } });

    res.status(200).json({ message: 'Address removed' });
  } catch (error) {
    res.status(500).json({ message: 'Server error' });
  }
};
const getMyNotifications = async (req, res) => {
  try {
    const notifications = await prisma.notification.findMany({
      where: { userId: req.user.id },
      orderBy: { createdAt: 'desc' },
    });
    res.status(200).json({ notifications });
  } catch (error) {
    res.status(500).json({ message: 'Server error' });
  }
};

module.exports = { updateUser, toggleBlock, addAddress, removeAddress, getMyNotifications };