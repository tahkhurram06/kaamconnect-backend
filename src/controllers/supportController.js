const prisma = require('../config/prisma');

// user files a complaint
const createComplaint = async (req, res) => {
  try {
    const { bookingId, subject, message } = req.body;

    if (!subject || !message) {
      return res.status(400).json({ message: 'subject and message are required' });
    }

    const complaint = await prisma.complaint.create({
      data: { userId: req.user.id, bookingId: bookingId || null, subject, message },
    });

    const admins = await prisma.user.findMany({ where: { role: 'admin' } });
    if (admins.length) {
      await prisma.notification.createMany({
        data: admins.map((a) => ({
          userId: a.id,
          title: 'New complaint',
          body: subject,
        })),
      });
    }

    res.status(201).json({ message: 'Complaint filed', complaint });
  } catch (error) {
    res.status(500).json({ message: 'Server error' });
  }
};

// admin updates complaint status
const updateComplaint = async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;

    const allowed = ['Open', 'In_Review', 'Resolved'];
    if (!allowed.includes(status)) {
      return res.status(400).json({ message: 'Invalid status value' });
    }

    const complaint = await prisma.complaint.update({ where: { id }, data: { status } });

    res.status(200).json({ message: 'Complaint updated', complaint });
  } catch (error) {
    res.status(500).json({ message: 'Server error' });
  }
};

// public contact form submission, no login required
const submitContact = async (req, res) => {
  try {
    const { name, email, message } = req.body;

    if (!name || !email || !message) {
      return res.status(400).json({ message: 'name, email and message are required' });
    }

    const saved = await prisma.message.create({ data: { name, email, message } });

    res.status(201).json({ message: 'Message sent', data: saved });
  } catch (error) {
    res.status(500).json({ message: 'Server error' });
  }
};
const getMyComplaints = async (req, res) => {
  try {
    const complaints = await prisma.complaint.findMany({
      where: { userId: req.user.id },
      orderBy: { createdAt: 'desc' },
    });
    res.status(200).json({ complaints });
  } catch (error) {
    res.status(500).json({ message: 'Server error' });
  }
};

module.exports = { createComplaint, updateComplaint, submitContact, getMyComplaints };