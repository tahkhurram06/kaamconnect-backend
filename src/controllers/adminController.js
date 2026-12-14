const prisma = require("../config/prisma");

// admin needs every service, including disabled ones, or a disabled service
// could never be found again to re-enable it
const getAllServices = async (req, res) => {
  try {
    const services = await prisma.service.findMany({ orderBy: { name: "asc" } });
    res.status(200).json({ services });
  } catch (error) {
    res.status(500).json({ message: "Server error" });
  }
};

const getAllUsers = async (req, res) => {
  try {
    const users = await prisma.user.findMany({
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        phone: true,
        address: true,
        gender: true,
        blocked: true,
        available: true,
        joinedAt: true,
        vehicleType: true,
        vehicleReg: true,
        vehicleCapacity: true,
        verification: { select: { status: true } },
      },
      orderBy: { joinedAt: "desc" },
    });
    res.status(200).json({ count: users.length, users });
  } catch (error) {
    res.status(500).json({ message: "Server error" });
  }
};

const getAllVerifications = async (req, res) => {
  try {
    const verifications = await prisma.verification.findMany({
      include: {
        user: { select: { id: true, name: true, email: true, role: true } },
      },
      orderBy: { submittedAt: "desc" },
    });
    res.status(200).json({ count: verifications.length, verifications });
  } catch (error) {
    res.status(500).json({ message: "Server error" });
  }
};
const getAllComplaints = async (req, res) => {
  try {
    const complaints = await prisma.complaint.findMany({
      include: { user: { select: { name: true, email: true } } },
      orderBy: { createdAt: "desc" },
    });
    res.status(200).json({ count: complaints.length, complaints });
  } catch (error) {
    res.status(500).json({ message: "Server error" });
  }
};

// messages sent through the public Contact form
const getAllMessages = async (req, res) => {
  try {
    const messages = await prisma.message.findMany({ orderBy: { createdAt: "desc" } });
    res.status(200).json({ count: messages.length, messages });
  } catch (error) {
    res.status(500).json({ message: "Server error" });
  }
};

const markNotificationRead = async (req, res) => {
  try {
    const { id } = req.params;

    const existing = await prisma.notification.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ message: "Notification not found" });
    }
    if (existing.userId !== req.user.id) {
      return res.status(403).json({ message: "Not authorized to update this notification" });
    }

    const notif = await prisma.notification.update({
      where: { id },
      data: { read: true },
    });
    res.status(200).json({ message: "Marked as read", notification: notif });
  } catch (error) {
    res.status(500).json({ message: "Server error" });
  }
};

const markAllNotificationsRead = async (req, res) => {
  try {
    await prisma.notification.updateMany({
      where: { userId: req.user.id, read: false },
      data: { read: true },
    });
    res.status(200).json({ message: "All marked as read" });
  } catch (error) {
    res.status(500).json({ message: "Server error" });
  }
};

const broadcastNotification = async (req, res) => {
  try {
    const { title, body, role } = req.body;

    if (!title || !title.trim() || !body || !body.trim()) {
      return res.status(400).json({ message: "Title and body are required" });
    }

    const users = await prisma.user.findMany({ where: role ? { role } : {} });
    await prisma.notification.createMany({
      data: users.map((u) => ({ userId: u.id, title, body })),
    });

    res
      .status(200)
      .json({ message: `Notification sent to ${users.length} users` });
  } catch (error) {
    res.status(500).json({ message: "Server error" });
  }
};

const updateService = async (req, res) => {
  try {
    const { id } = req.params;
    const { price, active, name, desc } = req.body;

    if (price !== undefined && (typeof price !== "number" || !Number.isFinite(price) || price < 0)) {
      return res.status(400).json({ message: "price must be a non-negative number" });
    }
    if (name !== undefined && (typeof name !== "string" || !name.trim())) {
      return res.status(400).json({ message: "name must not be empty" });
    }

    const service = await prisma.service.update({
      where: { id },
      data: {
        ...(price !== undefined && { price }),
        ...(active !== undefined && { active }),
        ...(name !== undefined && { name }),
        ...(desc !== undefined && { desc }),
      },
    });

    res.status(200).json({ message: "Service updated", service });
  } catch (error) {
    res.status(500).json({ message: "Server error" });
  }
};

const updateSettings = async (req, res) => {
  try {
    const { platformFeePct, perKm } = req.body;

    if (
      platformFeePct !== undefined &&
      (typeof platformFeePct !== "number" || !Number.isFinite(platformFeePct) || platformFeePct < 0 || platformFeePct > 100)
    ) {
      return res.status(400).json({ message: "platformFeePct must be a number between 0 and 100" });
    }
    if (perKm !== undefined && (typeof perKm !== "number" || !Number.isFinite(perKm) || perKm < 0)) {
      return res.status(400).json({ message: "perKm must be a non-negative number" });
    }

    const settings = await prisma.settings.update({
      where: { id: 1 },
      data: {
        ...(platformFeePct !== undefined && { platformFeePct }),
        ...(perKm !== undefined && { perKm }),
      },
    });

    res.status(200).json({ message: "Settings updated", settings });
  } catch (error) {
    res.status(500).json({ message: "Server error" });
  }
};
const getUsersByRole = async (req, res) => {
  try {
    const { role } = req.query;
    const users = await prisma.user.findMany({
      where: { ...(role ? { role } : {}), blocked: false },
      select: {
        id: true,
        name: true,
        phone: true,
        role: true,
        available: true,
        gender: true,
        verification: { select: { status: true } },
      },
      orderBy: { name: "asc" },
    });
    res.status(200).json({ users });
  } catch (error) {
    res.status(500).json({ message: "Server error" });
  }
};
module.exports = {
  getAllServices,
  getAllUsers,
  getAllVerifications,
  getAllComplaints,
  getAllMessages,
  markNotificationRead,
  markAllNotificationsRead,
  broadcastNotification,
  updateService,
  updateSettings,
  getUsersByRole,
};
