const express = require("express");
const router = express.Router();
const {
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
} = require("../controllers/adminController");
const { getAllBookings } = require("../controllers/bookingController");
const { protect, authorize } = require("../middleware/authMiddleware");

router.get("/services", protect, authorize("admin"), getAllServices);
router.get("/users", protect, authorize("admin"), getAllUsers);
router.get("/bookings", protect, authorize("admin"), getAllBookings);
router.get("/verifications", protect, authorize("admin"), getAllVerifications);
router.get("/complaints", protect, authorize("admin"), getAllComplaints);
router.get("/messages", protect, authorize("admin"), getAllMessages);
router.patch("/notifications/:id", protect, markNotificationRead);
router.post("/notifications/read-all", protect, markAllNotificationsRead);
router.post(
  "/notifications/broadcast",
  protect,
  authorize("admin"),
  broadcastNotification,
);
router.patch("/services/:id", protect, authorize("admin"), updateService);
router.patch("/settings", protect, authorize("admin"), updateSettings);
router.get("/users-by-role", protect, authorize("admin"), getUsersByRole);

module.exports = router;
