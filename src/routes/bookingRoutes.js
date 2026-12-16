const express = require("express");
const router = express.Router();
const {
  createBooking,
  getMyBookings,
  getAvailableBookings,
  assignBooking,
  acceptJob,
  rejectJob,
  dropJob,
  addTransport,
  rescheduleBooking,
  setBookingStatus,
  markBookingPaid,
  updateDriverLocation,
  getAllBookings,
  getBookingById,
  addReview,
  getMyPartnerBookings,
} = require("../controllers/bookingController");
const { requestExtraCharge, respondToExtraCharge } = require("../controllers/extraChargeController");
const { protect, authorize } = require("../middleware/authMiddleware");

router.post("/", protect, authorize("customer"), createBooking);
router.get("/my", protect, authorize("customer"), getMyBookings);
router.get(
  "/available",
  protect,
  authorize("worker", "driver"),
  getAvailableBookings,
);
router.get(
  "/mine-as-partner",
  protect,
  authorize("worker", "driver"),
  getMyPartnerBookings,
);
router.post("/:id/assign", protect, authorize("admin"), assignBooking);
router.post("/:id/accept", protect, authorize("worker", "driver"), acceptJob);
router.post("/:id/decline", protect, authorize("worker", "driver"), rejectJob);
router.post("/:id/drop", protect, authorize("worker", "driver"), dropJob);
router.post("/:id/extra-charges", protect, authorize("worker", "driver"), requestExtraCharge);
router.patch("/:id/extra-charges/:chargeId", protect, respondToExtraCharge);
router.patch("/:id/transport", protect, authorize("customer"), addTransport);
router.patch("/:id/reschedule", protect, authorize("customer"), rescheduleBooking);
router.patch("/:id/status", protect, setBookingStatus);
router.patch("/:id/payment", protect, authorize("worker", "driver", "admin"), markBookingPaid);
router.patch("/:id/location", protect, authorize("driver"), updateDriverLocation);
router.get("/all", protect, authorize("admin"), getAllBookings);
router.get("/:id", protect, getBookingById);
router.post("/:id/reviews", protect, addReview);

module.exports = router;
