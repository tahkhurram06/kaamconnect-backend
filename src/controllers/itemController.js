const prisma = require("../config/prisma");
const { normalizeStage, shapeItem } = require("../utils/items");

const STAGE_ORDER = ["Not_Packed", "Packed", "Loaded", "Delivered"];
// which stage INDEX a role is allowed to advance an item FROM: crew members
// scan tags as they pack/load, the driver confirms loading/final handoff, and
// the customer only ever confirms the one thing that's genuinely their call
// to make, that the delivery actually arrived.
const ROLE_CAN_ADVANCE_FROM = {
  worker: [0, 1],
  driver: [1, 2],
  customer: [2],
};

// an item's booking determines who is allowed to touch it: its customer,
// its assigned driver, any of its assigned crew, or an admin
async function canAccessItem(item, user) {
  if (user.role === "admin") return true;
  const booking = await prisma.booking.findUnique({
    where: { id: item.bookingId },
    include: { workers: true },
  });
  if (!booking) return false;
  return (
    booking.customerId === user.id ||
    booking.driverId === user.id ||
    booking.workers.some((w) => w.workerId === user.id)
  );
}

// update an item's stage (Not_Packed -> Packed -> Loaded -> Delivered) and/or damageStatus
const updateItem = async (req, res) => {
  try {
    const { id } = req.params;
    const { stage: rawStage, damageStatus } = req.body;
    const stage = rawStage !== undefined ? normalizeStage(rawStage) : undefined;

    const allowedStage = ["Not_Packed", "Packed", "Loaded", "Delivered"];
    const allowedDamage = ["Reported", "Under_Review", "Resolved", "Rejected"];

    if (stage !== undefined && !allowedStage.includes(stage)) {
      return res.status(400).json({ message: "Invalid stage value" });
    }
    if (damageStatus && !allowedDamage.includes(damageStatus)) {
      return res.status(400).json({ message: "Invalid damage status" });
    }
    // reviewing a damage report (Under_Review/Resolved/Rejected) is an admin
    // call; a customer, driver or crew member filing a report uses the
    // separate reportDamage endpoint, which always sets "Reported"
    if (damageStatus !== undefined && req.user.role !== "admin") {
      return res.status(403).json({ message: "Only an admin can review a damage report" });
    }

    const existing = await prisma.item.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ message: "Item not found" });
    }
    if (!(await canAccessItem(existing, req.user))) {
      return res.status(403).json({ message: "Not authorized to update this item" });
    }

    if (stage !== undefined && req.user.role !== "admin") {
      const fromIdx = STAGE_ORDER.indexOf(existing.stage);
      const toIdx = STAGE_ORDER.indexOf(stage);
      const allowedFrom = ROLE_CAN_ADVANCE_FROM[req.user.role] || [];
      if (toIdx !== fromIdx + 1 || !allowedFrom.includes(fromIdx)) {
        return res.status(403).json({ message: "Not authorized to set this item's stage" });
      }
    }

    const item = await prisma.item.update({
      where: { id },
      data: {
        ...(stage !== undefined && { stage }),
        ...(damageStatus !== undefined && { damageStatus }),
      },
    });

    res.status(200).json({ message: "Item updated", item: shapeItem(item) });
  } catch (error) {
    res.status(500).json({ message: "Server error" });
  }
};

// customer reports damage on an item, with before/after photo data
const reportDamage = async (req, res) => {
  try {
    const { id } = req.params;
    const { note, before, after } = req.body;

    const item = await prisma.item.findUnique({ where: { id } });
    if (!item) {
      return res.status(404).json({ message: "Item not found" });
    }
    if (!(await canAccessItem(item, req.user))) {
      return res.status(403).json({ message: "Not authorized to report damage on this item" });
    }

    const booking = await prisma.booking.findUnique({
      where: { id: item.bookingId },
    });

    const updated = await prisma.item.update({
      where: { id },
      data: {
        damageStatus: "Reported",
        damageReportedAt: new Date(),
        damageNote: note,
        damageBefore: before,
        damageAfter: after,
      },
    });

    const admins = await prisma.user.findMany({ where: { role: "admin" } });
    if (admins.length) {
      await prisma.notification.createMany({
        data: admins.map((a) => ({
          userId: a.id,
          title: "Damage reported",
          body: `${item.name} (${id}) was reported damaged.`,
        })),
      });
    }
    if (booking?.customerId) {
      await prisma.notification.create({
        data: {
          userId: booking.customerId,
          title: "Damage report filed",
          body: `Your report for ${item.name} was sent to the admin.`,
        },
      });
    }

    res.status(200).json({ message: "Damage reported", item: shapeItem(updated) });
  } catch (error) {
    res.status(500).json({ message: "Server error" });
  }
};

// admin fetches all items that have a damage report status
const getDamagedItems = async (req, res) => {
  try {
    const items = await prisma.item.findMany({
      where: { damageStatus: { not: null } },
      orderBy: { damageReportedAt: "desc" },
    });
    res.status(200).json({ items });
  } catch (error) {
    res.status(500).json({ message: "Server error" });
  }
};

module.exports = { updateItem, reportDamage, getDamagedItems };
