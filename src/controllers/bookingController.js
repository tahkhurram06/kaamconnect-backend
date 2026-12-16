const { Prisma } = require("../generated/prisma");
const prisma = require("../config/prisma");
const { calculateEstimate, VEHICLES } = require("../utils/pricing");
const { nextBookingId, expandItems } = require("../utils/ids");
const { shapeItems } = require("../utils/items");
const { haversineKm } = require("../utils/geo");
const { notify, notifyMany } = require("../utils/notify");
const { fmtDate, fmtTime, isValidTime } = require("../utils/when");
const { alertPartnersOfJob } = require("../utils/jobAlerts");

// matches the frontend's own area() (utils/format.js): the first comma-separated
// segment of an address, e.g. "Block 13-D, Gulshan-e-Iqbal, Karachi" -> "Block 13-D"
const area = (addr = "") => addr.split(",")[0];

// services that need a driver + vehicle, vs. services that need crew members
const DRIVER_SERVICES = ["transport"];
const WORKER_SERVICES = ["labour", "loading", "unloading", "packing", "unpacking"];
const needsDriver = (services = []) => services.some((s) => DRIVER_SERVICES.includes(s));
const needsWorkers = (services = []) => services.some((s) => WORKER_SERVICES.includes(s));

// shapes a booking so the frontend's expected b.estimate.{lines,subtotal,fee,total}
// always exists, and so its items carry a numeric stage + a single damage object
function withEstimate(booking) {
  if (!booking) return booking;
  // approved extra charges are added on top of the estimate; pending and
  // declined ones never count towards what the customer owes
  const extraTotal = (booking.extraCharges || [])
    .filter((c) => c.status === "Approved")
    .reduce((sum, c) => sum + c.amount, 0);
  return {
    ...booking,
    extraTotal,
    amountDue: booking.estimateTotal == null ? null : booking.estimateTotal + extraTotal,
    ...(booking.items && { items: shapeItems(booking.items) }),
    estimate: {
      lines: booking.estimateLines || [],
      subtotal: booking.estimateSubtotal,
      fee: booking.estimateFee,
      total: booking.estimateTotal,
    },
    driverLocation:
      booking.driverLat != null && booking.driverLng != null
        ? { lat: booking.driverLat, lng: booking.driverLng, updatedAt: booking.driverLocationAt }
        : null,
  };
}

function withEstimates(bookings) {
  return bookings.map(withEstimate);
}

const bookingInclude = {
  inventory: true,
  items: true,
  extraCharges: {
    orderBy: { createdAt: "asc" },
    include: { requestedBy: { select: { id: true, name: true } } },
  },
  workers: {
    include: {
      worker: {
        select: { id: true, name: true, phone: true },
      },
    },
  },
  driver: {
    select: {
      id: true,
      name: true,
      phone: true,
      vehicleType: true,
    },
  },
};

// CREATE BOOKING
const createBooking = async (req, res) => {
  try {
    const {
      pickup,
      pickupFloor,
      dropoff,
      dropFloor,
      distanceKm,
      houseSize,
      femaleOnly,
      date,
      time,
      services,
      vehicle,
      workersNeeded,
      inventory,
      pickupCoords,
      dropCoords,
    } = req.body;

    if (!pickup || !dropoff || !date) {
      return res.status(400).json({
        message: "pickup, dropoff and date are required",
      });
    }

    const parsedDate = new Date(date);
    if (Number.isNaN(parsedDate.getTime())) {
      return res.status(400).json({ message: "Invalid booking date" });
    }
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    if (parsedDate < today) {
      return res.status(400).json({ message: "Booking date cannot be in the past" });
    }

    if (
      distanceKm != null &&
      (typeof distanceKm !== "number" || !Number.isFinite(distanceKm) || distanceKm < 0 || distanceKm > 3000)
    ) {
      return res.status(400).json({ message: "distanceKm must be a number between 0 and 3000" });
    }

    // the frontend lets a customer nudge the map's straight-line distance to
    // match the actual route, but road distance is never shorter than the
    // straight line — a value well under that is a lowballed estimate, not a
    // genuine shortcut
    if (
      distanceKm != null &&
      pickupCoords &&
      dropCoords &&
      typeof pickupCoords.lat === "number" &&
      typeof pickupCoords.lng === "number" &&
      typeof dropCoords.lat === "number" &&
      typeof dropCoords.lng === "number"
    ) {
      const straightLineKm = haversineKm(pickupCoords, dropCoords);
      if (distanceKm < straightLineKm * 0.5 - 1) {
        return res.status(400).json({
          message: "The distance entered looks too low for the selected locations",
        });
      }
    }

    if (inventory != null) {
      if (!Array.isArray(inventory) || inventory.length > 100) {
        return res.status(400).json({ message: "inventory must be a list of at most 100 items" });
      }
      for (const line of inventory) {
        if (
          !line ||
          typeof line.name !== "string" ||
          !line.name.trim() ||
          !Number.isInteger(line.qty) ||
          line.qty < 1 ||
          line.qty > 100
        ) {
          return res.status(400).json({
            message: "Each inventory item needs a name and a quantity between 1 and 100",
          });
        }
      }
    }

    const catalog = await prisma.service.findMany({
      where: { active: true },
    });

    if (!Array.isArray(services) || !services.length) {
      return res.status(400).json({ message: "At least one service must be selected" });
    }
    const catalogIds = new Set(catalog.map((s) => s.id));
    if (!services.every((s) => catalogIds.has(s))) {
      return res.status(400).json({ message: "One or more selected services are invalid or unavailable" });
    }

    const settings = await prisma.settings.findUnique({
      where: { id: 1 },
    });

    const estimateResult = calculateEstimate(
      {
        houseSize,
        services: services || [],
        distanceKm,
        vehicle,
      },
      catalog,
      settings,
    );

    const wantsDriver = needsDriver(services);
    const wantsWorkers = needsWorkers(services);

    // nextBookingId() counts existing rows, so two requests arriving at once can
    // compute the same id; retry with a freshly counted id on that collision.
    let id;
    let booking;
    for (let attempt = 0; attempt < 5; attempt++) {
      id = await nextBookingId();
      try {
        booking = await prisma.booking.create({
          data: {
            id,
            customerId: req.user.id,
            pickup,
            pickupFloor: pickupFloor || 0,
            dropoff,
            dropFloor: dropFloor || 0,
            distanceKm,
            houseSize,
            femaleOnly: !!femaleOnly,
            date: new Date(date),
            time,
            servicesIds: services || [],
            // only keep a vehicle/crew requirement when the customer actually booked that kind of help,
            // so drivers and crew members only ever see jobs that need them
            vehicle: wantsDriver ? vehicle : null,
            workersNeeded: wantsWorkers ? workersNeeded || 1 : 0,

            estimateSubtotal: estimateResult.subtotal,
            estimateFee: estimateResult.fee,
            estimateTotal: estimateResult.total,
            estimateLines: estimateResult.lines,

            inventory: {
              create: (inventory || []).map((l) => ({
                name: l.name,
                category: l.category,
                qty: l.qty,
                fragile: !!l.fragile,

                // Prisma schema defines units as String?
                // Frontend sends units as Number.
                units: l.units == null ? null : String(l.units),

                boxes: l.boxes,
              })),
            },
          },
          include: bookingInclude,
        });
        break;
      } catch (err) {
        if (err.code === "P2002" && attempt < 4) continue; // id collision, retry with a new one
        throw err;
      }
    }

    // Generate individual QR items
    const items = expandItems(id, inventory || []);

    if (items.length) {
      await prisma.item.createMany({
        data: items,
      });
    }

    const refreshed = await prisma.booking.findUnique({
      where: { id },
      include: bookingInclude,
    });

    // Notify customer
    await prisma.notification.create({
      data: {
        userId: req.user.id,
        title: "Booking received",
        body: `${id} is pending confirmation.`,
      },
    });

    // Notify admins
    const admins = await prisma.user.findMany({
      where: { role: "admin" },
    });

    const customer = await prisma.user.findUnique({
      where: { id: req.user.id },
    });

    await notifyMany(
      admins.map((a) => a.id),
      "New booking",
      `${id} from ${customer.name} needs review.`,
    );

    // open job: tell the verified partners who could take it (not awaited, never throws)
    alertPartnersOfJob(refreshed, {
      driver: needsDriver(refreshed.servicesIds),
      crew: refreshed.workersNeeded > 0,
      title: "New job available",
      areaOf: area,
    });

    res.status(201).json({
      message: "Booking created",
      booking: withEstimate(refreshed),
    });
  } catch (error) {
    console.error("CREATE BOOKING ERROR:", error);

    res.status(500).json({
      message: "Server error"
    });
  }
};

// GET CUSTOMER BOOKINGS
const getMyBookings = async (req, res) => {
  try {
    const bookings = await prisma.booking.findMany({
      where: { customerId: req.user.id },
      include: bookingInclude,
      orderBy: { createdAt: "desc" },
    });

    res.status(200).json({
      count: bookings.length,
      bookings: withEstimates(bookings),
    });
  } catch (error) {
    res.status(500).json({
      message: "Server error"
    });
  }
};

// GET AVAILABLE BOOKINGS
const getAvailableBookings = async (req, res) => {
  try {
    const role = req.user.role;
    const bookings = await prisma.booking.findMany({
      where: {
        status: { in: ['Pending', 'Confirmed', 'Assigned'] },
        declined: { none: { userId: req.user.id } },
        ...(role === 'driver'
          ? { driverId: null, servicesIds: { hasSome: DRIVER_SERVICES } }
          : {
              workersNeeded: { gt: 0 },
              workers: { none: { workerId: req.user.id } },
              ...(req.user.gender !== 'female' ? { femaleOnly: false } : {}),
            }),
      },
      include: bookingInclude,
      orderBy: { createdAt: 'desc' },
    });
    // a partner only gets the customer's full address once they accept the
    // job (getMyPartnerBookings / getBookingById); browsing open jobs only
    // reveals the area, matching what the frontend already displays here
    const masked = bookings.map((b) => ({ ...b, pickup: area(b.pickup), dropoff: area(b.dropoff) }));
    res.status(200).json({ count: bookings.length, bookings: withEstimates(masked) });
  } catch (error) {
    res.status(500).json({ message: 'Server error' });
  }
};
// GET BOOKING BY ID
const getBookingById = async (req, res) => {
  try {
    const { id } = req.params;

    const booking = await prisma.booking.findUnique({
      where: { id },
      include: {
        ...bookingInclude,
        customer: {
          select: {
            id: true,
            name: true,
            phone: true,
          },
        },
        reviews: true,
      },
    });

    if (!booking) {
      return res.status(404).json({
        message: "Booking not found",
      });
    }

    const isAllowed =
      req.user.role === "admin" ||
      booking.customerId === req.user.id ||
      booking.driverId === req.user.id ||
      booking.workers.some((w) => w.workerId === req.user.id);

    if (!isAllowed) {
      return res.status(403).json({
        message: "Not authorized to view this booking",
      });
    }

    res.status(200).json({
      booking: withEstimate(booking),
    });
  } catch (error) {
    res.status(500).json({
      message: "Server error"
    });
  }
};

// ASSIGN BOOKING
const assignBooking = async (req, res) => {
  try {
    const { id } = req.params;
    const { workerIds, driverId } = req.body;

    const booking = await prisma.booking.findUnique({
      where: { id },
    });

    if (!booking) {
      return res.status(404).json({
        message: "Booking not found",
      });
    }
    if (!["Pending", "Confirmed", "Assigned"].includes(booking.status)) {
      return res.status(400).json({ message: "This booking can no longer be assigned" });
    }

    await prisma.bookingWorker.deleteMany({
      where: { bookingId: id },
    });

    if (workerIds && workerIds.length) {
      await prisma.bookingWorker.createMany({
        data: workerIds.map((workerId) => ({
          bookingId: id,
          workerId,
        })),
      });
    }

    const updated = await prisma.booking.update({
      where: { id },
      data: {
        driverId: driverId || null,
        status: "Assigned",
      },
      include: bookingInclude,
    });

    // Notify customer
    await notify(
      booking.customerId,
      "Team assigned",
      `${id} now has ${(workerIds || []).length} worker(s)${driverId ? " and a driver" : ""}.`,
    );

    // Notify assigned workers and driver
    const assignedIds = [...(workerIds || []), ...(driverId ? [driverId] : [])];

    await notifyMany(assignedIds, "New assignment", `You were assigned to ${id}.`);

    res.status(200).json({
      message: "Booking assigned",
      booking: withEstimate(updated),
    });
  } catch (error) {
    res.status(500).json({
      message: "Server error"
    });
  }
};

// ACCEPT JOB
const acceptJob = async (req, res) => {
  try {
    const { id } = req.params;
    const role = req.user.role;

    const booking = await prisma.booking.findUnique({ where: { id }, include: { workers: true } });
    if (!booking) {
      return res.status(404).json({ message: 'Booking not found' });
    }

    if (!['Pending', 'Confirmed', 'Assigned'].includes(booking.status)) {
      return res.status(400).json({ message: 'This job is no longer open' });
    }

    const verification = await prisma.verification.findUnique({ where: { userId: req.user.id } });
    if (!req.user.available || verification?.status !== 'Verified') {
      return res.status(403).json({ message: 'Complete verification and set yourself available to accept jobs' });
    }

    if (role === 'driver') {
      if (!needsDriver(booking.servicesIds)) {
        return res.status(400).json({ message: 'This job does not need a driver' });
      }
    } else {
      if (booking.workersNeeded <= 0) {
        return res.status(400).json({ message: 'This job does not need crew members' });
      }
      if (booking.femaleOnly && req.user.gender !== 'female') {
        return res.status(403).json({ message: 'This job is for female crew members only' });
      }
    }

    // Claim the slot atomically: two partners racing for the same job (or the
    // last crew spot) must not both succeed. A plain read-then-write (as
    // above) can let both requests pass their check before either writes, so
    // this runs serializable and lets Postgres fail one side as a write
    // conflict instead of trusting a read that may already be stale.
    try {
      await prisma.$transaction(
        async (tx) => {
          if (role === 'driver') {
            const result = await tx.booking.updateMany({
              where: { id, OR: [{ driverId: null }, { driverId: req.user.id }] },
              data: { driverId: req.user.id },
            });
            if (result.count === 0) {
              throw Object.assign(new Error('A driver is already assigned to this job'), { code: 'TAKEN' });
            }
          } else {
            const already = await tx.bookingWorker.findUnique({
              where: { bookingId_workerId: { bookingId: id, workerId: req.user.id } },
            });
            if (!already) {
              const current = await tx.bookingWorker.count({ where: { bookingId: id } });
              if (current >= booking.workersNeeded) {
                throw Object.assign(new Error('This job already has enough crew members'), { code: 'TAKEN' });
              }
              await tx.bookingWorker.create({ data: { bookingId: id, workerId: req.user.id } });
            }
          }
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (err) {
      if (err.code === 'TAKEN') {
        return res.status(409).json({ message: err.message });
      }
      if (err.code === 'P2034' || err.code === 'P2002') {
        return res.status(409).json({ message: 'Someone else just took this spot. Please try another job.' });
      }
      throw err;
    }

    const refreshed = await prisma.booking.findUnique({ where: { id } });
    const newStatus = ['Pending', 'Confirmed'].includes(refreshed.status) ? 'Assigned' : refreshed.status;
    const updated = await prisma.booking.update({
      where: { id },
      data: { status: newStatus },
      include: bookingInclude,
    });

    await notify(booking.customerId, 'Partner accepted', `A verified ${role} accepted ${id}.`);

    res.status(200).json({ message: 'Job accepted', booking: withEstimate(updated) });
  } catch (error) {
    res.status(500).json({ message: 'Server error' });
  }
};
// DROP OUT OF AN ACCEPTED JOB
// A driver/crew member who accepted but can no longer do it steps back out.
// Their spot reopens for other partners, they won't be offered this job again,
// and the customer and admins are told so a replacement can be found. Not
// allowed once the job has started: that has to go through an admin.
const dropJob = async (req, res) => {
  try {
    const { id } = req.params;
    const isDriver = req.user.role === "driver";

    const booking = await prisma.booking.findUnique({ where: { id }, include: { workers: true } });
    if (!booking) {
      return res.status(404).json({ message: "Booking not found" });
    }

    const onJob = isDriver
      ? booking.driverId === req.user.id
      : booking.workers.some((w) => w.workerId === req.user.id);
    if (!onJob) {
      return res.status(403).json({ message: "You are not assigned to this job" });
    }
    if (!["Pending", "Confirmed", "Assigned"].includes(booking.status)) {
      return res.status(400).json({
        message: "You can only drop out before the job starts. Contact support if you cannot finish it.",
      });
    }

    const othersLeft = isDriver
      ? booking.workers.length > 0
      : Boolean(booking.driverId) || booking.workers.some((w) => w.workerId !== req.user.id);

    await prisma.$transaction(async (tx) => {
      if (isDriver) {
        await tx.booking.updateMany({
          where: { id, driverId: req.user.id },
          data: { driverId: null, driverLat: null, driverLng: null, driverLocationAt: null },
        });
      } else {
        await tx.bookingWorker.deleteMany({ where: { bookingId: id, workerId: req.user.id } });
      }
      // never offer the same job back to someone who dropped out of it
      await tx.bookingDecline.upsert({
        where: { bookingId_userId: { bookingId: id, userId: req.user.id } },
        update: {},
        create: { bookingId: id, userId: req.user.id },
      });
      // nobody left on the job: it is open again, not "Assigned"
      if (!othersLeft && booking.status === "Assigned") {
        await tx.booking.update({ where: { id }, data: { status: "Confirmed" } });
      }
    });

    const who = isDriver ? "driver" : "crew member";
    await notify(
      booking.customerId,
      "A partner dropped out",
      `The ${who} on ${id} can no longer do the job. We are finding a replacement and will let you know.`,
    );
    const admins = await prisma.user.findMany({ where: { role: "admin" } });
    await notifyMany(
      admins.map((a) => a.id),
      "Partner dropped out",
      `${req.user.name || "A " + who} (${who}) dropped out of ${id}. It needs a replacement.`,
    );

    // the slot is open again: tell other eligible partners (the one who dropped
    // out has a decline row, so they are not alerted about it)
    alertPartnersOfJob(booking, { driver: isDriver, crew: !isDriver, title: "Job needs a replacement", areaOf: area });

    res.status(200).json({ message: "You have dropped out of this job" });
  } catch (error) {
    console.error("DROP JOB ERROR:", error);
    res.status(500).json({ message: "Server error" });
  }
};

// REJECT JOB
const rejectJob = async (req, res) => {
  try {
    const { id } = req.params;

    await prisma.bookingDecline.upsert({
      where: {
        bookingId_userId: {
          bookingId: id,
          userId: req.user.id,
        },
      },
      update: {},
      create: {
        bookingId: id,
        userId: req.user.id,
      },
    });

    res.status(200).json({
      message: "Job declined",
    });
  } catch (error) {
    res.status(500).json({
      message: "Server error"
    });
  }
};

// ADD TRANSPORT TO AN EXISTING BOOKING
// Lets a customer who only booked crew members add a driver/vehicle
// afterwards, so they don't have to create a second booking for it.
const addTransport = async (req, res) => {
  try {
    const { id } = req.params;
    const { vehicle } = req.body;

    if (!VEHICLES.some((v) => v.id === vehicle)) {
      return res.status(400).json({ message: "Invalid vehicle" });
    }

    const booking = await prisma.booking.findUnique({ where: { id } });
    if (!booking) {
      return res.status(404).json({ message: "Booking not found" });
    }
    if (booking.customerId !== req.user.id) {
      return res.status(403).json({ message: "Not authorized to change this booking" });
    }
    if (!["Pending", "Confirmed", "Assigned"].includes(booking.status)) {
      return res.status(400).json({ message: "Transport can only be added before the move starts" });
    }
    if (booking.servicesIds.includes("transport")) {
      return res.status(400).json({ message: "This booking already includes transport" });
    }

    const catalog = await prisma.service.findMany({ where: { active: true } });
    if (!catalog.some((s) => s.id === "transport")) {
      return res.status(400).json({ message: "Transport service is not available right now" });
    }

    const settings = await prisma.settings.findUnique({ where: { id: 1 } });
    const services = [...booking.servicesIds, "transport"];
    const estimateResult = calculateEstimate(
      { houseSize: booking.houseSize, services, distanceKm: booking.distanceKm, vehicle },
      catalog,
      settings,
    );

    const updated = await prisma.booking.update({
      where: { id },
      data: {
        servicesIds: services,
        vehicle,
        estimateSubtotal: estimateResult.subtotal,
        estimateFee: estimateResult.fee,
        estimateTotal: estimateResult.total,
        estimateLines: estimateResult.lines,
      },
      include: bookingInclude,
    });

    await prisma.notification.create({
      data: {
        userId: booking.customerId,
        title: "Transport added",
        body: `${id} now needs a driver. We'll match one shortly.`,
      },
    });

    res.status(200).json({ message: "Transport added", booking: withEstimate(updated) });
  } catch (error) {
    res.status(500).json({ message: "Server error" });
  }
};

// UPDATE BOOKING STATUS
const setBookingStatus = async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;

    const allowed = [
      "Pending",
      "Confirmed",
      "Assigned",
      "In_Progress",
      "Completed",
      "Cancelled",
    ];

    if (!allowed.includes(status)) {
      return res.status(400).json({
        message: "Invalid status value",
      });
    }

    const booking = await prisma.booking.findUnique({
      where: { id },
      include: { workers: true },
    });

    if (!booking) {
      return res.status(404).json({
        message: "Booking not found",
      });
    }

    const isCustomer = booking.customerId === req.user.id;
    const isDriver = booking.driverId === req.user.id;
    const isWorker = booking.workers.some((w) => w.workerId === req.user.id);

    // Admins only review/confirm new bookings and can cancel when something
    // goes wrong; Assigned comes from actually assigning a team (see
    // assignBooking), and In_Progress/Completed only from the driver/crew
    // doing the work, so status can't drift ahead of what's really happened.
    const canTransition =
      (req.user.role === "admin" &&
        ((status === "Confirmed" && booking.status === "Pending") ||
          (status === "Cancelled" && !["Completed", "Cancelled"].includes(booking.status)))) ||
      (isCustomer &&
        status === "Cancelled" &&
        ["Pending", "Confirmed", "Assigned"].includes(booking.status)) ||
      ((isDriver || isWorker) &&
        ((booking.status === "Assigned" && status === "In_Progress") ||
          (booking.status === "In_Progress" && status === "Completed")));

    if (!canTransition) {
      return res.status(403).json({ message: "Not authorized to change this booking's status" });
    }

    const updated = await prisma.booking.update({
      where: { id },
      data: { status },
      include: bookingInclude,
    });

    await notify(booking.customerId, "Booking update", `${id} is now ${status.replace("_", " ")}.`);

    // the assigned driver/crew only ever learn about a job through its own
    // notifications, so a cancellation has to reach them too, not just the
    // customer who requested it
    if (status === "Cancelled") {
      const partnerIds = [booking.driverId, ...booking.workers.map((w) => w.workerId)].filter(Boolean);
      await notifyMany(partnerIds, "Booking cancelled", `${id} was cancelled.`);
    }

    res.status(200).json({
      message: "Status updated",
      booking: withEstimate(updated),
    });
  } catch (error) {
    res.status(500).json({
      message: "Server error"
    });
  }
};

// RESCHEDULE A BOOKING
// Same window as cancelling: allowed until the move starts, including after a
// driver/crew has accepted. The assigned team keeps the job, so they're told
// the new time right away.
const rescheduleBooking = async (req, res) => {
  try {
    const { id } = req.params;
    const { date, time } = req.body;

    if (!date || !time) {
      return res.status(400).json({ message: "date and time are required" });
    }
    const parsedDate = new Date(date);
    if (Number.isNaN(parsedDate.getTime())) {
      return res.status(400).json({ message: "Invalid booking date" });
    }
    if (!isValidTime(time)) {
      return res.status(400).json({ message: "Invalid time" });
    }
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    if (parsedDate < today) {
      return res.status(400).json({ message: "Booking date cannot be in the past" });
    }

    const booking = await prisma.booking.findUnique({ where: { id }, include: { workers: true } });
    if (!booking) {
      return res.status(404).json({ message: "Booking not found" });
    }
    if (booking.customerId !== req.user.id) {
      return res.status(403).json({ message: "Not authorized to change this booking" });
    }
    if (!["Pending", "Confirmed", "Assigned"].includes(booking.status)) {
      return res.status(400).json({ message: "A booking can only be rescheduled before the move starts" });
    }
    if (booking.date.getTime() === parsedDate.getTime() && booking.time === time) {
      return res.status(400).json({ message: "That is already the booked date and time" });
    }

    const updated = await prisma.booking.update({
      where: { id },
      data: { date: parsedDate, time },
      include: bookingInclude,
    });

    const when = `${fmtDate(parsedDate)} at ${fmtTime(time)}`;

    const partnerIds = [booking.driverId, ...booking.workers.map((w) => w.workerId)].filter(Boolean);
    await notifyMany(partnerIds, "Booking rescheduled", `${id} has moved to ${when}.`);

    const admins = await prisma.user.findMany({ where: { role: "admin" } });
    await notifyMany(
      admins.map((a) => a.id),
      "Booking rescheduled",
      `${id} has moved to ${when}.`,
    );

    res.status(200).json({ message: "Booking rescheduled", booking: withEstimate(updated) });
  } catch (error) {
    console.error("RESCHEDULE BOOKING ERROR:", error);
    res.status(500).json({ message: "Server error" });
  }
};

// MARK BOOKING PAID (cash/JazzCash/Easypaisa/bank transfer, collected in person)
const markBookingPaid = async (req, res) => {
  try {
    const { id } = req.params;
    const { method } = req.body;

    const allowedMethods = ["Cash", "JazzCash", "Easypaisa", "BankTransfer"];
    if (!allowedMethods.includes(method)) {
      return res.status(400).json({ message: "Invalid payment method" });
    }

    const booking = await prisma.booking.findUnique({
      where: { id },
      include: { workers: true },
    });

    if (!booking) {
      return res.status(404).json({ message: "Booking not found" });
    }

    if (booking.status !== "Completed") {
      return res.status(400).json({ message: "Payment can only be recorded once the job is completed" });
    }

    if (booking.paymentStatus === "Paid") {
      return res.status(409).json({ message: "This booking is already marked as paid" });
    }

    // only whoever actually collected the money (the driver/crew who did the
    // job) or an admin correcting a record can confirm payment — the customer
    // isn't the one marking "I paid", since that'd make the check meaningless
    const isDriver = booking.driverId === req.user.id;
    const isWorker = booking.workers.some((w) => w.workerId === req.user.id);
    const isAllowed = req.user.role === "admin" || isDriver || isWorker;

    if (!isAllowed) {
      return res.status(403).json({ message: "Not authorized to record payment for this booking" });
    }

    const updated = await prisma.booking.update({
      where: { id },
      data: {
        paymentStatus: "Paid",
        paymentMethod: method,
        paidAt: new Date(),
      },
      include: bookingInclude,
    });

    res.status(200).json({
      message: "Payment recorded",
      booking: withEstimate(updated),
    });
  } catch (error) {
    res.status(500).json({ message: "Server error" });
  }
};

// UPDATE DRIVER LOCATION (live tracking)
const updateDriverLocation = async (req, res) => {
  try {
    const { id } = req.params;
    const { lat, lng } = req.body;

    if (typeof lat !== "number" || typeof lng !== "number" || Number.isNaN(lat) || Number.isNaN(lng)) {
      return res.status(400).json({ message: "lat and lng must be numbers" });
    }
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      return res.status(400).json({ message: "lat/lng out of range" });
    }

    const booking = await prisma.booking.findUnique({ where: { id } });
    if (!booking) {
      return res.status(404).json({ message: "Booking not found" });
    }

    if (booking.driverId !== req.user.id) {
      return res.status(403).json({ message: "Not authorized to update this booking's location" });
    }
    if (booking.status !== "Assigned" && booking.status !== "In_Progress") {
      return res.status(400).json({ message: "Location updates are only allowed while the booking is active" });
    }

    const updated = await prisma.booking.update({
      where: { id },
      data: { driverLat: lat, driverLng: lng, driverLocationAt: new Date() },
      include: bookingInclude,
    });

    res.status(200).json({
      message: "Location updated",
      booking: withEstimate(updated),
    });
  } catch (error) {
    res.status(500).json({ message: "Server error" });
  }
};

// GET ALL BOOKINGS (ADMIN)
const getAllBookings = async (req, res) => {
  try {
    const bookings = await prisma.booking.findMany({
      include: {
        ...bookingInclude,
        customer: {
          select: {
            id: true,
            name: true,
            email: true,
            phone: true,
          },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    res.status(200).json({
      count: bookings.length,
      bookings: withEstimates(bookings),
    });
  } catch (error) {
    res.status(500).json({
      message: "Server error"
    });
  }
};

// ADD REVIEW
const addReview = async (req, res) => {
  try {
    const { id } = req.params;
    const { toId, stars, comment } = req.body;

    const booking = await prisma.booking.findUnique({
      where: { id },
      include: { workers: true },
    });

    if (!booking) {
      return res.status(404).json({
        message: "Booking not found",
      });
    }

    if (booking.customerId !== req.user.id) {
      return res.status(403).json({ message: "Not authorized to review this booking" });
    }
    if (booking.status !== "Completed") {
      return res.status(400).json({ message: "This booking is not completed yet" });
    }
    const eligible = booking.driverId === toId || booking.workers.some((w) => w.workerId === toId);
    if (!eligible) {
      return res.status(400).json({ message: "This person was not part of this booking" });
    }
    if (!Number.isInteger(stars) || stars < 1 || stars > 5) {
      return res.status(400).json({ message: "stars must be a whole number from 1 to 5" });
    }

    const existingReview = await prisma.review.findFirst({
      where: { bookingId: id, fromId: req.user.id, toId },
    });
    if (existingReview) {
      return res.status(409).json({ message: "You already reviewed this person for this booking" });
    }

    const reviewer = await prisma.user.findUnique({
      where: { id: req.user.id },
    });

    const review = await prisma.review.create({
      data: {
        bookingId: id,
        toId,
        fromId: req.user.id,
        fromName: reviewer.name,
        stars,
        comment,
      },
    });

    await prisma.booking.update({
      where: { id },
      data: { reviewed: true },
    });

    res.status(201).json({
      message: "Review submitted",
      review,
    });
  } catch (error) {
    res.status(500).json({
      message: "Server error"
    });
  }
};

// GET PARTNER BOOKINGS
const getMyPartnerBookings = async (req, res) => {
  try {
    const role = req.user.role;

    const bookings = await prisma.booking.findMany({
      where:
        role === "driver"
          ? { driverId: req.user.id }
          : { workers: { some: { workerId: req.user.id } } },
      include: {
        ...bookingInclude,
        customer: {
          select: {
            id: true,
            name: true,
            phone: true,
          },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    res.status(200).json({
      count: bookings.length,
      bookings: withEstimates(bookings),
    });
  } catch (error) {
    res.status(500).json({
      message: "Server error"
    });
  }
};

// EXPORTS
module.exports = {
  createBooking,
  getMyBookings,
  getAvailableBookings,
  getBookingById,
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
  addReview,
  getMyPartnerBookings,
  withEstimate,
  bookingInclude,
};
