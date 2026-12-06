const prisma = require('../config/prisma');

const getPublicServices = async (req, res) => {
  try {
    const services = await prisma.service.findMany({ where: { active: true } });
    res.status(200).json({ services });
  } catch (error) {
    res.status(500).json({ message: 'Server error' });
  }
};
const getPublicSettings = async (req, res) => {
  try {
    const settings = await prisma.settings.findUnique({ where: { id: 1 } });
    res.status(200).json({ settings });
  } catch (error) {
    res.status(500).json({ message: 'Server error' });
  }
};

module.exports = { getPublicServices, getPublicSettings };