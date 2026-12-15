const jwt = require('jsonwebtoken');
const prisma = require('../config/prisma');

// Verifies the JWT token and attaches a fresh copy of the user to req.user.
// A DB lookup (rather than trusting the token's payload) means a blocked
// account is locked out immediately, not just after its token expires.
const protect = async (req, res, next) => {
  let token;

  const authHeader = req.headers.authorization;

  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.split(' ')[1];
  }

  if (!token) {
    return res.status(401).json({ message: 'Not authorized, no token provided' });
  }

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    const user = await prisma.user.findUnique({
      where: { id: decoded.id },
      select: { id: true, name: true, role: true, blocked: true, gender: true, available: true },
    });

    if (!user) {
      return res.status(401).json({ message: 'Not authorized, user not found' });
    }
    if (user.blocked) {
      return res.status(403).json({ message: 'This account has been blocked. Please contact support.' });
    }

    req.user = user; // { id, name, role, blocked, gender, available }
    next();
  } catch (error) {
    return res.status(401).json({ message: 'Not authorized, token invalid or expired' });
  }
};

// Restricts route to specific roles
// Usage: authorize('admin') or authorize('worker', 'admin')
const authorize = (...allowedRoles) => {
  return (req, res, next) => {
    if (!req.user || !allowedRoles.includes(req.user.role)) {
      return res.status(403).json({ message: 'Access denied for your role' });
    }
    next();
  };
};

module.exports = { protect, authorize };