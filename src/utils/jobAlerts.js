const prisma = require("../config/prisma");
const push = require("./push");
const { fmtDate } = require("./when");

// Tells the partners who could take a job that it is open: when a booking is
// created, and again when a driver/crew member drops out and leaves a gap.
// This is the main reason push notifications exist: crew shouldn't have to keep
// the app open to find work.
//
// It reaches only verified, available, unblocked partners who match the job
// (a driver for a transport job, crew for a labour job, women only where the job
// says so) and who have not already declined it. They get an in-app notification
// plus a push, but no WhatsApp, so a busy day can't burn through paid templates.
//
// Never throws: alerting must never fail the booking it is about.
async function alertPartnersOfJob(booking, { driver, crew, title, areaOf }) {
  try {
    const roles = [];
    if (driver) roles.push({ role: "driver" });
    if (crew) roles.push({ role: "worker", ...(booking.femaleOnly ? { gender: "female" } : {}) });
    if (!roles.length) return;

    const partners = await prisma.user.findMany({
      where: {
        blocked: false,
        available: true,
        verification: { is: { status: "Verified" } },
        declinedBookings: { none: { bookingId: booking.id } },
        OR: roles,
      },
      select: { id: true, role: true },
    });
    if (!partners.length) return;

    const body = `${booking.houseSize || "A move"}: ${areaOf(booking.pickup)} to ${areaOf(booking.dropoff)} on ${fmtDate(booking.date)}. Open KaamConnect to accept.`;
    await prisma.notification.createMany({
      data: partners.map((p) => ({ userId: p.id, title, body })),
    });
    // each role lands on its own dashboard, where the open jobs are listed
    for (const role of ["driver", "worker"]) {
      const ids = partners.filter((p) => p.role === role).map((p) => p.id);
      if (ids.length) await push.sendPush(ids, { title, body, url: `/${role}` });
    }
  } catch (error) {
    console.error("JOB ALERT ERROR:", error.message);
  }
}

module.exports = { alertPartnersOfJob };
