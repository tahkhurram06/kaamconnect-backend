import { describe, it, expect, vi, beforeEach } from "vitest";
import { installPrismaMock, mockRes } from "./helpers/mockPrisma";

const prismaMock = require("../src/config/prisma");
const { requestExtraCharge, respondToExtraCharge } = require("../src/controllers/extraChargeController");
const { withEstimate } = require("../src/controllers/bookingController");

const driver = { id: "driver-1", role: "driver", name: "Dan" };
const customer = { id: "cust-1", role: "customer" };

const booking = (over = {}) => ({
  id: "KC-1001",
  customerId: "cust-1",
  driverId: "driver-1",
  workers: [{ workerId: "worker-1" }],
  status: "In_Progress",
  paymentStatus: "Unpaid",
  estimateTotal: 10000,
  extraCharges: [],
  ...over,
});

beforeEach(() => {
  installPrismaMock(prismaMock);
  prismaMock.booking.findUnique.mockResolvedValue(booking());
  prismaMock.extraCharge.create.mockResolvedValue({ id: "ec-1" });
  prismaMock.extraCharge.updateMany.mockResolvedValue({ count: 1 });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

const ask = (body, user = driver) => ({ params: { id: "KC-1001" }, user, body });

describe("requestExtraCharge", () => {
  it("creates a pending request and tells the customer", async () => {
    const res = mockRes();
    await requestExtraCharge(ask({ amount: 1500, reason: "Extra two flights of stairs" }), res);

    expect(res.status).toHaveBeenCalledWith(201);
    expect(prismaMock.extraCharge.create).toHaveBeenCalledWith({
      data: { bookingId: "KC-1001", requestedById: "driver-1", amount: 1500, reason: "Extra two flights of stairs" },
    });
    const note = prismaMock.notification.create.mock.calls[0][0].data;
    expect(note.userId).toBe("cust-1");
    expect(note.body).toContain("Rs 1,500");
  });

  it("lets a crew member on the booking ask too", async () => {
    const res = mockRes();
    await requestExtraCharge(ask({ amount: 500, reason: "Waited an hour for keys" }, { id: "worker-1", role: "worker" }), res);
    expect(res.status).toHaveBeenCalledWith(201);
  });

  it("rejects bad amounts and vague reasons before touching the database", async () => {
    for (const body of [
      { amount: 0, reason: "valid reason" },
      { amount: -5, reason: "valid reason" },
      { amount: 12.5, reason: "valid reason" },
      { amount: "abc", reason: "valid reason" },
      { amount: 50001, reason: "valid reason" },
      { amount: 500, reason: "ok" },
      { amount: 500, reason: "x".repeat(201) },
      { amount: 500 },
    ]) {
      const res = mockRes();
      await requestExtraCharge(ask(body), res);
      expect(res.status).toHaveBeenCalledWith(400);
    }
    expect(prismaMock.booking.findUnique).not.toHaveBeenCalled();
    expect(prismaMock.extraCharge.create).not.toHaveBeenCalled();
  });

  it("refuses someone who is not on the job", async () => {
    const res = mockRes();
    await requestExtraCharge(ask({ amount: 500, reason: "valid reason" }, { id: "driver-9", role: "driver" }), res);
    expect(res.status).toHaveBeenCalledWith(403);
    expect(prismaMock.extraCharge.create).not.toHaveBeenCalled();
  });

  it("only works while the job is under way, and before it is paid", async () => {
    for (const over of [{ status: "Completed" }, { status: "Pending" }, { status: "Cancelled" }, { paymentStatus: "Paid" }]) {
      prismaMock.booking.findUnique.mockResolvedValue(booking(over));
      const res = mockRes();
      await requestExtraCharge(ask({ amount: 500, reason: "valid reason" }), res);
      expect(res.status).toHaveBeenCalledWith(400);
    }
    expect(prismaMock.extraCharge.create).not.toHaveBeenCalled();
  });

  it("allows only one waiting request at a time", async () => {
    prismaMock.booking.findUnique.mockResolvedValue(booking({ extraCharges: [{ id: "ec-0" }] }));
    const res = mockRes();
    await requestExtraCharge(ask({ amount: 500, reason: "valid reason" }), res);
    expect(res.status).toHaveBeenCalledWith(409);
  });

  it("404s on an unknown booking", async () => {
    prismaMock.booking.findUnique.mockResolvedValue(null);
    const res = mockRes();
    await requestExtraCharge(ask({ amount: 500, reason: "valid reason" }), res);
    expect(res.status).toHaveBeenCalledWith(404);
  });
});

describe("respondToExtraCharge", () => {
  const pending = (over = {}) => ({ id: "ec-1", bookingId: "KC-1001", requestedById: "driver-1", amount: 1500, reason: "Extra stairs", status: "Pending", booking: booking(), ...over });
  const answer = (decision, user = customer, chargeId = "ec-1") => ({ params: { id: "KC-1001", chargeId }, user, body: { decision } });

  beforeEach(() => {
    prismaMock.extraCharge.findUnique.mockResolvedValue(pending());
    prismaMock.user.findMany.mockResolvedValue([{ id: "admin-1" }]);
  });

  it("customer approves: marks it approved and tells the requester", async () => {
    const res = mockRes();
    await respondToExtraCharge(answer("approve"), res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(prismaMock.extraCharge.updateMany).toHaveBeenCalledWith({
      where: { id: "ec-1", status: "Pending" },
      data: expect.objectContaining({ status: "Approved", respondedAt: expect.any(Date) }),
    });
    expect(prismaMock.notification.create.mock.calls[0][0].data).toMatchObject({ userId: "driver-1", title: "Extra charge approved" });
  });

  it("customer declines: also alerts the admins", async () => {
    const res = mockRes();
    await respondToExtraCharge(answer("decline"), res);

    expect(prismaMock.extraCharge.updateMany.mock.calls[0][0].data.status).toBe("Declined");
    const adminRows = prismaMock.notification.createMany.mock.calls[0][0].data;
    expect(adminRows).toEqual([expect.objectContaining({ userId: "admin-1", title: "Extra charge declined" })]);
  });

  it("only the booking's customer can approve or decline (403, never 401)", async () => {
    for (const user of [driver, { id: "cust-2", role: "customer" }, { id: "admin-1", role: "admin" }]) {
      const res = mockRes();
      await respondToExtraCharge(answer("approve", user), res);
      expect(res.status).toHaveBeenCalledWith(403);
    }
    expect(prismaMock.extraCharge.updateMany).not.toHaveBeenCalled();
  });

  it("the requester can withdraw a waiting request, but not approve their own", async () => {
    const withdraw = mockRes();
    await respondToExtraCharge(answer("cancel", driver), withdraw);
    expect(withdraw.status).toHaveBeenCalledWith(200);
    expect(prismaMock.extraCharge.updateMany.mock.calls[0][0].data.status).toBe("Cancelled");

    const self = mockRes();
    await respondToExtraCharge(answer("approve", driver), self);
    expect(self.status).toHaveBeenCalledWith(403);

    const other = mockRes();
    await respondToExtraCharge(answer("cancel", customer), other);
    expect(other.status).toHaveBeenCalledWith(403);
  });

  it("cannot answer twice, even if two taps race", async () => {
    prismaMock.extraCharge.findUnique.mockResolvedValue(pending({ status: "Approved" }));
    const late = mockRes();
    await respondToExtraCharge(answer("decline"), late);
    expect(late.status).toHaveBeenCalledWith(409);

    prismaMock.extraCharge.findUnique.mockResolvedValue(pending());
    prismaMock.extraCharge.updateMany.mockResolvedValue({ count: 0 }); // another request got there first
    const race = mockRes();
    await respondToExtraCharge(answer("approve"), race);
    expect(race.status).toHaveBeenCalledWith(409);
    expect(prismaMock.notification.create).not.toHaveBeenCalled();
  });

  it("is closed once the booking is cancelled or paid", async () => {
    for (const over of [{ status: "Cancelled" }, { paymentStatus: "Paid" }]) {
      prismaMock.extraCharge.findUnique.mockResolvedValue(pending({ booking: booking(over) }));
      const res = mockRes();
      await respondToExtraCharge(answer("approve"), res);
      expect(res.status).toHaveBeenCalledWith(400);
    }
  });

  it("rejects an unknown decision, and a charge from another booking", async () => {
    const bad = mockRes();
    await respondToExtraCharge(answer("maybe"), bad);
    expect(bad.status).toHaveBeenCalledWith(400);

    prismaMock.extraCharge.findUnique.mockResolvedValue(pending({ bookingId: "KC-2000" }));
    const wrong = mockRes();
    await respondToExtraCharge(answer("approve"), wrong);
    expect(wrong.status).toHaveBeenCalledWith(404);
  });
});

describe("withEstimate — what the customer owes", () => {
  const charges = [
    { amount: 1500, status: "Approved" },
    { amount: 700, status: "Approved" },
    { amount: 900, status: "Pending" },
    { amount: 400, status: "Declined" },
    { amount: 300, status: "Cancelled" },
  ];

  it("adds only approved extra charges to the estimate", () => {
    const b = withEstimate({ id: "KC-1", estimateTotal: 10000, extraCharges: charges });
    expect(b.extraTotal).toBe(2200);
    expect(b.amountDue).toBe(12200);
  });

  it("is unchanged for a booking without extra charges", () => {
    const b = withEstimate({ id: "KC-1", estimateTotal: 10000 });
    expect(b.extraTotal).toBe(0);
    expect(b.amountDue).toBe(10000);
  });

  it("stays null when there is no estimate to add to", () => {
    expect(withEstimate({ id: "KC-1", estimateTotal: null, extraCharges: charges }).amountDue).toBeNull();
  });
});
