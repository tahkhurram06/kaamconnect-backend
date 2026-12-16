const prisma = require("../config/prisma");

// The browser needs this public key to subscribe. It is public by design (the
// private half stays on the server). null tells the frontend alerts aren't
// switched on yet, so it can hide the button instead of failing.
const getPublicKey = (req, res) => {
  res.status(200).json({ publicKey: process.env.VAPID_PUBLIC_KEY || null });
};

// Saves (or re-assigns) this browser's subscription to the logged-in user.
// Keyed by endpoint: if someone else logs in on the same browser, the
// subscription moves to them instead of piling up under the old user.
const subscribe = async (req, res) => {
  try {
    const { endpoint, keys } = req.body || {};
    if (
      typeof endpoint !== "string" ||
      !/^https:\/\//.test(endpoint) ||
      endpoint.length > 2048 ||
      typeof keys?.p256dh !== "string" ||
      typeof keys?.auth !== "string"
    ) {
      return res.status(400).json({ message: "Invalid push subscription" });
    }

    await prisma.pushSubscription.upsert({
      where: { endpoint },
      update: { userId: req.user.id, p256dh: keys.p256dh, auth: keys.auth },
      create: { userId: req.user.id, endpoint, p256dh: keys.p256dh, auth: keys.auth },
    });
    res.status(201).json({ message: "Alerts turned on" });
  } catch (error) {
    console.error("PUSH SUBSCRIBE ERROR:", error);
    res.status(500).json({ message: "Server error" });
  }
};

// Only removes the caller's own subscription, never someone else's.
const unsubscribe = async (req, res) => {
  try {
    const { endpoint } = req.body || {};
    if (typeof endpoint !== "string") {
      return res.status(400).json({ message: "endpoint is required" });
    }
    await prisma.pushSubscription.deleteMany({ where: { endpoint, userId: req.user.id } });
    res.status(200).json({ message: "Alerts turned off" });
  } catch (error) {
    console.error("PUSH UNSUBSCRIBE ERROR:", error);
    res.status(500).json({ message: "Server error" });
  }
};

module.exports = { getPublicKey, subscribe, unsubscribe };
