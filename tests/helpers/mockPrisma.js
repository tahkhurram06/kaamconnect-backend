import { vi } from "vitest";

// Controllers all `require("../config/prisma")`, which is a singleton
// instance (module.exports = prisma), so every file that requires it shares
// the exact same object. Vitest's module mocking (vi.mock/vi.doMock) doesn't
// reliably reach a require() buried inside this CJS codebase's own nested
// requires, so instead we take the real singleton and overwrite its model
// delegates in place with vi.fn()s — the controllers never see a different
// object, just different (mocked) methods on it.
function mockShape() {
  return {
    booking: {
      findUnique: vi.fn(),
      findMany: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
      count: vi.fn(),
    },
    bookingDecline: { upsert: vi.fn(), deleteMany: vi.fn() },
    extraCharge: { findUnique: vi.fn(), create: vi.fn(), updateMany: vi.fn() },
    pushSubscription: { findMany: vi.fn(), upsert: vi.fn(), deleteMany: vi.fn() },
    bookingWorker: {
      findUnique: vi.fn(),
      count: vi.fn(),
      create: vi.fn(),
      createMany: vi.fn(),
      deleteMany: vi.fn(),
    },
    notification: {
      create: vi.fn(),
      createMany: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
      deleteMany: vi.fn(),
    },
    review: { findFirst: vi.fn(), create: vi.fn() },
    item: { findUnique: vi.fn(), update: vi.fn() },
    // notify()/notifyMany() always look up the recipient's phone number;
    // default to "nobody has one" so a test that doesn't care about SMS
    // doesn't have to mock these just to avoid a crash.
    user: { findMany: vi.fn().mockResolvedValue([]), findUnique: vi.fn().mockResolvedValue(null), update: vi.fn() },
    savedAddress: { deleteMany: vi.fn() },
    message: { findMany: vi.fn() },
    verification: { findUnique: vi.fn(), deleteMany: vi.fn() },
    service: { findMany: vi.fn() },
    settings: { findUnique: vi.fn() },
    $transaction: vi.fn(),
  };
}

// Replaces every model delegate on the real prisma singleton with a fresh
// set of vi.fn()s. Call this in beforeEach so each test starts clean.
export function installPrismaMock(prisma) {
  Object.assign(prisma, mockShape());
  return prisma;
}

// a res object that records what status()/json() were called with, the way
// the real Express res does, without needing an actual HTTP server
export function mockRes() {
  const res = {};
  res.status = vi.fn(() => res);
  res.json = vi.fn((body) => {
    res.body = body;
    return res;
  });
  return res;
}
