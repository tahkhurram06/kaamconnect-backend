const STAGE_ORDER = ["Not_Packed", "Packed", "Loaded", "Delivered"];

// The frontend's ItemTracker sends/expects a numeric stage index (0-3), while
// Prisma stores the enum string. This lets either form come in from a client.
function normalizeStage(stage) {
  if (typeof stage === "number") return STAGE_ORDER[stage];
  return stage;
}

// Shapes an item for the frontend's ItemTracker: a numeric stage index instead
// of the raw enum string, and a single `damage` object instead of four flat
// damage* fields (null when nothing has been reported).
function shapeItem(item) {
  if (!item) return item;
  const { damageStatus, damageNote, damageBefore, damageAfter, damageReportedAt, ...rest } = item;
  return {
    ...rest,
    stage: STAGE_ORDER.indexOf(item.stage),
    damage: damageStatus
      ? { status: damageStatus, note: damageNote, before: damageBefore, after: damageAfter, reportedAt: damageReportedAt }
      : null,
  };
}

function shapeItems(items = []) {
  return items.map(shapeItem);
}

module.exports = { STAGE_ORDER, normalizeStage, shapeItem, shapeItems };
