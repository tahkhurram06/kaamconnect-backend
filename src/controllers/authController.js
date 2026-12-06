const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");
const prisma = require("../config/prisma");
const { sendPasswordResetEmail } = require("../utils/mail");

// public signup can only create these roles; admin accounts are provisioned separately
const SIGNUP_ROLES = ["customer", "worker", "driver"];

// relations the frontend expects on every user object it receives
const USER_INCLUDE = { savedAddresses: true, verification: true, reviewsAbout: true };

// mirrors the frontend's own validators (utils/format.js) so the server never
// trusts input the UI would have blocked anyway
const isValidEmail = (v = "") => /^\S+@\S+\.\S+$/.test(v.trim());
const isValidPhone = (v = "") => /^03\d{2}-?\d{7}$/.test(v.trim());

// signup
const signup = async (req, res) => {
  try {
    const {
      name,
      email,
      password,
      role,
      phone,
      address,
      gender,
      vehicleType,
      vehicleReg,
      vehicleCapacity,
    } = req.body;

    if (!name || !email || !password || !role) {
      return res
        .status(400)
        .json({ message: "name, email, password and role are required" });
    }

    if (!SIGNUP_ROLES.includes(role)) {
      return res.status(400).json({ message: "Invalid role for signup" });
    }

    if (!isValidEmail(email)) {
      return res.status(400).json({ message: "Enter a valid email address" });
    }

    if (phone && !isValidPhone(phone)) {
      return res.status(400).json({ message: "Enter a valid Pakistani mobile number, e.g. 0300-1234567" });
    }

    if (password.length < 6) {
      return res.status(400).json({ message: "Password must be at least 6 characters" });
    }

    const existing = await prisma.user.findUnique({
      where: { email: email.trim().toLowerCase() },
    });
    if (existing) {
      return res
        .status(400)
        .json({ message: "An account with this email already exists" });
    }

    const passwordHash = await bcrypt.hash(password, 10);

    const user = await prisma.user.create({
      data: {
        name,
        email: email.trim().toLowerCase(),
        passwordHash,
        role,
        phone,
        address: address || "",
        gender: gender || "",
        vehicleType: role === "driver" ? vehicleType : undefined,
        vehicleReg: role === "driver" ? vehicleReg : undefined,
        vehicleCapacity: role === "driver" ? vehicleCapacity : undefined,
      },
      include: USER_INCLUDE,
    });

    // notify admins of new signup
    const admins = await prisma.user.findMany({ where: { role: "admin" } });
    if (admins.length) {
      await prisma.notification.createMany({
        data: admins.map((a) => ({
          userId: a.id,
          title: "New signup",
          body: `${user.name} joined as ${user.role}.`,
        })),
      });
    }

    const token = jwt.sign(
      { id: user.id, role: user.role },
      process.env.JWT_SECRET,
      { expiresIn: "7d" },
    );

    const { passwordHash: _ph, resetTokenHash: _rth, resetTokenExpiry: _rte, ...safeUser } = user;
    res.status(201).json({
      message: "Signup successful",
      token,
      user: safeUser,
    });
  } catch (error) {
    res.status(500).json({ message: "Server error" });
  }
};

// login
const login = async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res
        .status(400)
        .json({ message: "Email and password are required" });
    }

    const user = await prisma.user.findUnique({
      where: { email: email.trim().toLowerCase() },
      include: USER_INCLUDE,
    });
    if (!user) {
      return res.status(400).json({ message: "Wrong email or password" });
    }
    if (user.blocked) {
      return res
        .status(403)
        .json({
          message: "This account has been blocked. Please contact support.",
        });
    }

    const isMatch = await bcrypt.compare(password, user.passwordHash);
    if (!isMatch) {
      return res.status(400).json({ message: "Wrong email or password" });
    }

    const token = jwt.sign(
      { id: user.id, role: user.role },
      process.env.JWT_SECRET,
      { expiresIn: "7d" },
    );

    const { passwordHash: _ph, resetTokenHash: _rth, resetTokenExpiry: _rte, ...safeUser } = user;
    res.status(200).json({
      message: "Login successful",
      token,
      user: safeUser,
    });
  } catch (error) {
    res.status(500).json({ message: "Server error" });
  }
};

// get my own info, with saved addresses and verification
const getMe = async (req, res) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user.id },
      include: { savedAddresses: true, verification: true, reviewsAbout: true },
    });

    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }

    const { passwordHash, resetTokenHash, resetTokenExpiry, ...safeUser } = user;
    res.status(200).json({ user: safeUser });
  } catch (error) {
    res.status(500).json({ message: "Server error" });
  }
};

// forgot password: always respond the same way, whether or not the email
// exists, so this endpoint can't be used to check which emails are registered
const forgotPassword = async (req, res) => {
  try {
    const { email } = req.body;
    if (!email) {
      return res.status(400).json({ message: "Email is required" });
    }

    const user = await prisma.user.findUnique({ where: { email: email.trim().toLowerCase() } });
    if (user) {
      const token = crypto.randomBytes(32).toString("hex");
      const resetTokenHash = crypto.createHash("sha256").update(token).digest("hex");
      await prisma.user.update({
        where: { id: user.id },
        data: { resetTokenHash, resetTokenExpiry: new Date(Date.now() + 15 * 60 * 1000) },
      });

      const resetUrl = `${process.env.FRONTEND_URL || "http://localhost:5173"}/reset-password?token=${token}&email=${encodeURIComponent(user.email)}`;
      await sendPasswordResetEmail(user.email, resetUrl);
    }

    res.status(200).json({ message: "If that email is registered, a reset link has been sent." });
  } catch (error) {
    res.status(500).json({ message: "Server error" });
  }
};

// reset password: consumes the token so it can't be replayed
const resetPassword = async (req, res) => {
  try {
    const { email, token, password } = req.body;
    if (!email || !token || !password) {
      return res.status(400).json({ message: "Email, token and new password are required" });
    }
    if (password.length < 6) {
      return res.status(400).json({ message: "Password must be at least 6 characters" });
    }

    const user = await prisma.user.findUnique({ where: { email: email.trim().toLowerCase() } });
    const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
    if (!user || !user.resetTokenHash || user.resetTokenHash !== tokenHash || user.resetTokenExpiry < new Date()) {
      return res.status(400).json({ message: "This reset link is invalid or has expired." });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    await prisma.user.update({
      where: { id: user.id },
      data: { passwordHash, resetTokenHash: null, resetTokenExpiry: null },
    });

    res.status(200).json({ message: "Password updated. You can now log in." });
  } catch (error) {
    res.status(500).json({ message: "Server error" });
  }
};

module.exports = { signup, login, getMe, forgotPassword, resetPassword };
