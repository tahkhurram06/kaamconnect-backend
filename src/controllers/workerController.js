const prisma = require('../config/prisma');

// create worker profile
const createWorkerProfile = async (req, res) => {
  try {
    const { skills, area, pricePerDay } = req.body;

    if (!area || !pricePerDay) {
      return res.status(400).json({ message: 'Area and pricePerDay are required' });
    }

    const existingProfile = await prisma.workerProfile.findUnique({
      where: { userId: req.user.id },
    });
    if (existingProfile) {
      return res.status(400).json({ message: 'Worker profile already exists' });
    }

    const profile = await prisma.workerProfile.create({
      data: {
        userId: req.user.id,
        skills: skills || [],
        area,
        pricePerDay,
      },
    });

    res.status(201).json({ message: 'Worker profile created', profile });
  } catch (error) {
    res.status(500).json({ message: 'Server error' });
  }
};

// get my own worker profile
const getMyWorkerProfile = async (req, res) => {
  try {
    const profile = await prisma.workerProfile.findUnique({
      where: { userId: req.user.id },
      include: { user: { select: { name: true, email: true, phone: true } } },
    });

    if (!profile) {
      return res.status(404).json({ message: 'Worker profile not found' });
    }

    res.status(200).json({ profile });
  } catch (error) {
    res.status(500).json({ message: 'Server error' });
  }
};

// update my worker profile
const updateMyWorkerProfile = async (req, res) => {
  try {
    const { skills, area, pricePerDay, available } = req.body;

    const existingProfile = await prisma.workerProfile.findUnique({
      where: { userId: req.user.id },
    });
    if (!existingProfile) {
      return res.status(404).json({ message: 'Worker profile not found' });
    }

    const profile = await prisma.workerProfile.update({
      where: { userId: req.user.id },
      data: {
        ...(skills !== undefined && { skills }),
        ...(area !== undefined && { area }),
        ...(pricePerDay !== undefined && { pricePerDay }),
        ...(available !== undefined && { available }),
      },
    });

    res.status(200).json({ message: 'Worker profile updated', profile });
  } catch (error) {
    res.status(500).json({ message: 'Server error' });
  }
};

// browse all available workers
const getAllWorkers = async (req, res) => {
  try {
    const workers = await prisma.workerProfile.findMany({
      where: { available: true },
      include: { user: { select: { name: true, phone: true } } },
    });

    res.status(200).json({ count: workers.length, workers });
  } catch (error) {
    res.status(500).json({ message: 'Server error' });
  }
};

module.exports = {
  createWorkerProfile,
  getMyWorkerProfile,
  updateMyWorkerProfile,
  getAllWorkers,
};