const crypto = require('crypto');
const bcrypt = require('bcrypt');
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

    // Gender decides who can see and take women-only jobs, and an admin checks it
    // against the partner's ID when verifying. Once verified it is fixed, so
    // nobody can switch it afterwards to reach jobs meant for the other group.
    // Admins can still correct a genuine mistake. (403, not 401: a 401 would log
    // the user out in the frontend.)
    if (gender !== undefined && req.user.role !== 'admin') {
      const current = await prisma.user.findUnique({
        where: { id },
        select: { role: true, gender: true, verification: { select: { status: true } } },
      });
      const isPartner = current && (current.role === 'worker' || current.role === 'driver');
      const changing = (current?.gender || '') !== (gender || '');
      if (isPartner && changing && current.verification?.status === 'Verified') {
        return res.status(403).json({
          message: "Your gender can't be changed after verification. Please contact support if it is wrong.",
        });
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


// Bookings that are still live. Deleting an account in the middle of one would
// leave a customer or crew waiting on someone who is gone.
const LIVE_STATUSES = ['Pending', 'Confirmed', 'Assigned', 'In_Progress'];

// DELETE OWN ACCOUNT
// Wipes the personal details and signs the account out for good. The row itself
// is kept, anonymised, because finished bookings, reviews and complaints refer
// to it and other people's records (a crew's earnings history, a customer's
// dispute) must stay intact.
const deleteMyAccount = async (req, res) => {
  try {
    const { password } = req.body || {};
    if (!password || typeof password !== 'string') {
      return res.status(400).json({ message: 'Enter your password to delete your account' });
    }
    if (req.user.role === 'admin') {
      return res.status(403).json({ message: 'Admin accounts cannot be deleted here' });
    }

    const user = await prisma.user.findUnique({ where: { id: req.user.id } });
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }
    if (!(await bcrypt.compare(password, user.passwordHash))) {
      // 403, not 401: the frontend treats any 401 as an expired session and logs the user out
      return res.status(403).json({ message: 'Incorrect password' });
    }

    const live = await prisma.booking.count({
      where: {
        status: { in: LIVE_STATUSES },
        ...(user.role === 'customer'
          ? { customerId: user.id }
          : { OR: [{ driverId: user.id }, { workers: { some: { workerId: user.id } } }] }),
      },
    });
    if (live > 0) {
      return res.status(409).json({
        message:
          user.role === 'customer'
            ? 'You still have bookings in progress. Cancel them or wait until they are finished, then try again.'
            : 'You still have jobs that are not finished. Complete them or drop out of them, then try again.',
      });
    }

    // random, never-revealed password: the old one must stop working even if
    // someone still holds a login token (the account is also blocked below)
    const unusable = await bcrypt.hash(crypto.randomBytes(32).toString('hex'), 10);

    await prisma.$transaction(async (tx) => {
      await tx.savedAddress.deleteMany({ where: { userId: user.id } });
      await tx.verification.deleteMany({ where: { userId: user.id } }); // CNIC, selfie, licence
      await tx.notification.deleteMany({ where: { userId: user.id } });
      await tx.pushSubscription.deleteMany({ where: { userId: user.id } }); // stop alerts to their devices
      await tx.bookingDecline.deleteMany({ where: { userId: user.id } });
      await tx.user.update({
        where: { id: user.id },
        data: {
          name: 'Deleted user',
          email: `deleted-${user.id}@deleted.invalid`,
          passwordHash: unusable,
          phone: null,
          address: null,
          gender: null,
          profileImage: null,
          vehicleType: null,
          vehicleReg: null,
          vehicleCapacity: null,
          resetTokenHash: null,
          resetTokenExpiry: null,
          available: false,
          blocked: true,
        },
      });
    });

    res.status(200).json({ message: 'Your account has been deleted' });
  } catch (error) {
    console.error('DELETE ACCOUNT ERROR:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

module.exports = { updateUser, toggleBlock, addAddress, removeAddress, getMyNotifications, deleteMyAccount };
