const prisma = require("../config/prisma");
const { notify, notifyMany } = require("../utils/notify");
const { withEstimate, bookingInclude } = require("./bookingController");

// Extra charges: on moving day the driver/crew can ask for more (extra stairs,
// heavier items, waiting time...). The amount only counts towards what the
// customer owes once the customer approves it in the app, so nobody is surprised
// by a price change they never agreed to, and there is a record of it.

const MAX_AMOUNT = 50000; // PKR, per request: a sanity cap against typos
const rs = (n) => `Rs ${Number(n).toLocaleString("en-US")}`;

// the booking with its extra charges, shaped for the frontend
const reload = (id) =>
  prisma.booking
    .findUnique({ where: { id }, include: bookingInclude })
    .then((b) => withEstimate(b));

// REQUEST AN EXTRA CHARGE (driver or crew member on the booking)
const requestExtraCharge = async (req, res) => {
  try {
    const { id } = req.params;
    const amount = Number(req.body.amount);
    const reason = typeof req.body.reason === "string" ? req.body.reason.trim() : "";

    if (!Number.isInteger(amount) || amount < 1 || amount > MAX_AMOUNT) {
      return res.status(400).json({ message: `Enter a whole amount between Rs 1 and ${rs(MAX_AMOUNT)}` });
    }
    if (reason.length < 5 || reason.length > 200) {
      return res.status(400).json({ message: "Explain the reason in 5 to 200 characters" });
    }

    const booking = await prisma.booking.findUnique({
      where: { id },
      include: { workers: true, extraCharges: { where: { status: "Pending" } } },
    });
    if (!booking) {
      return res.status(404).json({ message: "Booking not found" });
    }

    const onTheJob =
      booking.driverId === req.user.id || booking.workers.some((w) => w.workerId === req.user.id);
    if (!onTheJob) {
      return res.status(403).json({ message: "Only the driver or crew on this booking can request an extra charge" });
    }
    if (!["Assigned", "In_Progress"].includes(booking.status)) {
      return res.status(400).json({ message: "Extra charges can only be requested while the job is under way" });
    }
    if (booking.paymentStatus === "Paid") {
      return res.status(400).json({ message: "This booking is already paid" });
    }
    if (booking.extraCharges.length > 0) {
      return res.status(409).json({ message: "There is already an extra charge waiting for the customer's answer" });
    }

    await prisma.extraCharge.create({
      data: { bookingId: id, requestedById: req.user.id, amount, reason },
    });

    await notify(
      booking.customerId,
      "Extra charge requested",
      `${id}: ${rs(amount)} for "${reason}". Open the booking to approve or decline.`,
    );

    res.status(201).json({ message: "Extra charge sent to the customer", booking: await reload(id) });
  } catch (error) {
    console.error("REQUEST EXTRA CHARGE ERROR:", error);
    res.status(500).json({ message: "Server error" });
  }
};

// ANSWER AN EXTRA CHARGE
// decision: "approve" | "decline" (the customer) or "cancel" (whoever asked,
// to withdraw a request that is still waiting)
const respondToExtraCharge = async (req, res) => {
  try {
    const { id, chargeId } = req.params;
    const { decision } = req.body;

    if (!["approve", "decline", "cancel"].includes(decision)) {
      return res.status(400).json({ message: "decision must be approve, decline or cancel" });
    }

    const charge = await prisma.extraCharge.findUnique({
      where: { id: chargeId },
      include: { booking: true },
    });
    if (!charge || charge.bookingId !== id) {
      return res.status(404).json({ message: "Extra charge not found" });
    }
    const booking = charge.booking;

    // 403 rather than 401 below: the frontend logs the user out on any 401
    if (decision === "cancel") {
      if (charge.requestedById !== req.user.id) {
        return res.status(403).json({ message: "Only the person who asked can withdraw this request" });
      }
    } else if (booking.customerId !== req.user.id) {
      return res.status(403).json({ message: "Only the customer can answer an extra charge" });
    }

    if (charge.status !== "Pending") {
      return res.status(409).json({ message: `This extra charge was already ${charge.status.toLowerCase()}` });
    }
    if (booking.status === "Cancelled" || booking.paymentStatus === "Paid") {
      return res.status(400).json({ message: "This booking is closed, so the charge can't be changed" });
    }

    const status = { approve: "Approved", decline: "Declined", cancel: "Cancelled" }[decision];
    // only flips a charge that is still Pending, so two quick taps can't both win
    const result = await prisma.extraCharge.updateMany({
      where: { id: chargeId, status: "Pending" },
      data: { status, respondedAt: new Date() },
    });
    if (result.count === 0) {
      return res.status(409).json({ message: "This extra charge was already answered" });
    }

    if (decision === "cancel") {
      await notify(booking.customerId, "Extra charge withdrawn", `${id}: the ${rs(charge.amount)} request was withdrawn.`);
    } else {
      const word = status.toLowerCase();
      await notify(charge.requestedById, `Extra charge ${word}`, `${id}: the customer ${word} your ${rs(charge.amount)} request.`);
      if (decision === "decline") {
        // a declined request is a possible dispute: let the admins know
        const admins = await prisma.user.findMany({ where: { role: "admin" } });
        await notifyMany(
          admins.map((a) => a.id),
          "Extra charge declined",
          `${id}: the customer declined ${rs(charge.amount)} ("${charge.reason}").`,
        );
      }
    }

    res.status(200).json({ message: `Extra charge ${status.toLowerCase()}`, booking: await reload(id) });
  } catch (error) {
    console.error("RESPOND EXTRA CHARGE ERROR:", error);
    res.status(500).json({ message: "Server error" });
  }
};

module.exports = { requestExtraCharge, respondToExtraCharge };
