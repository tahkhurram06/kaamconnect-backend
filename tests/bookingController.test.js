import { describe, it, expect, beforeEach } from "vitest";
import { installPrismaMock, mockRes } from "./helpers/mockPrisma";

const prismaMock = require("../src/config/prisma");

const {
  createBooking,
  acceptJob,
  setBookingStatus,
  markBookingPaid,
  assignBooking,
  addReview,
  rescheduleBooking,
  dropJob,
} = require("../src/controllers/bookingController");

beforeEach(() => {
  installPrismaMock(prismaMock);
  // default: run the transaction callback against the same mock client
  prismaMock.$transaction.mockImplementation((cb) => cb(prismaMock));
});

describe("createBooking — distance sanity check", () => {
  const KARACHI = { lat: 24.8607, lng: 67.0011 };
  const LAHORE = { lat: 31.5204, lng: 74.3587 };

  it("rejects a claimed distance far below the straight-line distance between the two points", async () => {
    const req = {
      user: { id: "cust-1" },
      body: {
        pickup: "Karachi",
        dropoff: "Lahore",
        date: new Date(Date.now() + 86400000).toISOString(),
        services: ["labour"],
        distanceKm: 1, // real straight-line distance is ~1055km
        pickupCoords: KARACHI,
        dropCoords: LAHORE,
      },
    };
    const res = mockRes();

    await createBooking(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.body.message).toMatch(/too low/i);
    expect(prismaMock.booking.create).not.toHaveBeenCalled();
  });

  it("accepts a plausible distance for the same two points", async () => {
    prismaMock.service.findMany.mockResolvedValue([{ id: "labour", name: "Labour", price: 500, active: true }]);
    prismaMock.settings.findUnique.mockResolvedValue({ id: 1, platformFeePct: 8, perKm: 120 });
    prismaMock.booking.count.mockResolvedValue(0);
    prismaMock.booking.create.mockResolvedValue({ id: "KC-1001" });
    prismaMock.booking.findUnique.mockResolvedValue({ id: "KC-1001", status: "Pending" });
    prismaMock.user.findMany.mockResolvedValue([]);
    prismaMock.user.findUnique.mockResolvedValue({ id: "cust-1", name: "Test Customer" });

    const req = {
      user: { id: "cust-1" },
      body: {
        pickup: "Karachi",
        dropoff: "Lahore",
        date: new Date(Date.now() + 86400000).toISOString(),
        services: ["labour"],
        distanceKm: 1100,
        pickupCoords: KARACHI,
        dropCoords: LAHORE,
      },
    };
    const res = mockRes();

    await createBooking(req, res);

    expect(res.status).toHaveBeenCalledWith(201);
    expect(prismaMock.booking.create).toHaveBeenCalledTimes(1);
  });

  it("skips the check entirely when no coordinates are sent", async () => {
    prismaMock.service.findMany.mockResolvedValue([{ id: "labour", name: "Labour", price: 500, active: true }]);
    prismaMock.settings.findUnique.mockResolvedValue({ id: 1, platformFeePct: 8, perKm: 120 });
    prismaMock.booking.count.mockResolvedValue(0);
    prismaMock.booking.create.mockResolvedValue({ id: "KC-1001" });
    prismaMock.booking.findUnique.mockResolvedValue({ id: "KC-1001", status: "Pending" });
    prismaMock.user.findMany.mockResolvedValue([]);
    prismaMock.user.findUnique.mockResolvedValue({ id: "cust-1", name: "Test Customer" });

    const req = {
      user: { id: "cust-1" },
      body: {
        pickup: "Somewhere",
        dropoff: "Elsewhere",
        date: new Date(Date.now() + 86400000).toISOString(),
        services: ["labour"],
        distanceKm: 1, // would fail the check if coords were present, but they aren't
      },
    };
    const res = mockRes();

    await createBooking(req, res);

    expect(res.status).toHaveBeenCalledWith(201);
  });
});

describe("acceptJob — race-condition handling", () => {
  const baseBooking = {
    id: "KC-1",
    status: "Pending",
    servicesIds: ["transport"],
    workersNeeded: 1,
    femaleOnly: false,
    workers: [],
    customerId: "cust-1",
  };

  it("lets a verified, available driver claim an open job", async () => {
    prismaMock.booking.findUnique
      .mockResolvedValueOnce(baseBooking) // initial lookup
      .mockResolvedValueOnce({ ...baseBooking, status: "Pending" }); // post-transaction refresh
    prismaMock.verification.findUnique.mockResolvedValue({ status: "Verified" });
    prismaMock.booking.updateMany.mockResolvedValue({ count: 1 });
    prismaMock.booking.update.mockResolvedValue({ ...baseBooking, status: "Assigned", driverId: "driver-1" });

    const req = {
      params: { id: "KC-1" },
      user: { id: "driver-1", role: "driver", available: true, gender: "male" },
    };
    const res = mockRes();

    await acceptJob(req, res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(prismaMock.booking.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ id: "KC-1" }) }),
    );
  });

  it("returns 409 when a second driver loses the race for the same job", async () => {
    prismaMock.booking.findUnique.mockResolvedValue(baseBooking);
    prismaMock.verification.findUnique.mockResolvedValue({ status: "Verified" });
    // updateMany affects 0 rows: someone else already grabbed the driver slot
    prismaMock.booking.updateMany.mockResolvedValue({ count: 0 });

    const req = {
      params: { id: "KC-1" },
      user: { id: "driver-2", role: "driver", available: true, gender: "male" },
    };
    const res = mockRes();

    await acceptJob(req, res);

    expect(res.status).toHaveBeenCalledWith(409);
    expect(res.body.message).toMatch(/already assigned/i);
    // must not have gone on to flip the booking's status
    expect(prismaMock.booking.update).not.toHaveBeenCalled();
  });

  it("returns 409 when a worker tries to claim the last crew slot that's already full", async () => {
    const booking = { ...baseBooking, servicesIds: ["labour"], workersNeeded: 2 };
    prismaMock.booking.findUnique.mockResolvedValue(booking);
    prismaMock.verification.findUnique.mockResolvedValue({ status: "Verified" });
    prismaMock.bookingWorker.findUnique.mockResolvedValue(null); // not already on this job
    prismaMock.bookingWorker.count.mockResolvedValue(2); // slots already full

    const req = {
      params: { id: "KC-1" },
      user: { id: "worker-3", role: "worker", available: true, gender: "male" },
    };
    const res = mockRes();

    await acceptJob(req, res);

    expect(res.status).toHaveBeenCalledWith(409);
    expect(res.body.message).toMatch(/enough crew/i);
    expect(prismaMock.bookingWorker.create).not.toHaveBeenCalled();
  });

  it("rejects an unverified or unavailable partner before touching the booking", async () => {
    prismaMock.booking.findUnique.mockResolvedValue(baseBooking);
    prismaMock.verification.findUnique.mockResolvedValue({ status: "Pending_Review" });

    const req = {
      params: { id: "KC-1" },
      user: { id: "driver-1", role: "driver", available: true, gender: "male" },
    };
    const res = mockRes();

    await acceptJob(req, res);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });

  it("rejects a job that's already closed out", async () => {
    prismaMock.booking.findUnique.mockResolvedValue({ ...baseBooking, status: "Completed" });

    const req = {
      params: { id: "KC-1" },
      user: { id: "driver-1", role: "driver", available: true, gender: "male" },
    };
    const res = mockRes();

    await acceptJob(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
  });
});

describe("setBookingStatus — who can transition what", () => {
  const assignedBooking = {
    id: "KC-1",
    status: "Assigned",
    customerId: "cust-1",
    driverId: "driver-1",
    workers: [{ workerId: "worker-1" }],
  };

  it("lets the customer cancel a Pending booking", async () => {
    prismaMock.booking.findUnique.mockResolvedValue({ ...assignedBooking, status: "Pending", driverId: null, workers: [] });
    prismaMock.booking.update.mockResolvedValue({ id: "KC-1", status: "Cancelled" });

    const req = { params: { id: "KC-1" }, body: { status: "Cancelled" }, user: { id: "cust-1", role: "customer" } };
    const res = mockRes();

    await setBookingStatus(req, res);

    expect(res.status).toHaveBeenCalledWith(200);
  });

  it("lets the customer cancel once a driver/crew has already accepted (Assigned)", async () => {
    prismaMock.booking.findUnique.mockResolvedValue(assignedBooking);
    prismaMock.booking.update.mockResolvedValue({ id: "KC-1", status: "Cancelled" });

    const req = { params: { id: "KC-1" }, body: { status: "Cancelled" }, user: { id: "cust-1", role: "customer" } };
    const res = mockRes();

    await setBookingStatus(req, res);

    expect(res.status).toHaveBeenCalledWith(200);
    // the driver and the assigned worker must both be notified
    expect(prismaMock.notification.createMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.arrayContaining([
          expect.objectContaining({ userId: "driver-1" }),
          expect.objectContaining({ userId: "worker-1" }),
        ]),
      }),
    );
  });

  it("does not let the customer cancel once the job is already In Progress", async () => {
    prismaMock.booking.findUnique.mockResolvedValue({ ...assignedBooking, status: "In_Progress" });

    const req = { params: { id: "KC-1" }, body: { status: "Cancelled" }, user: { id: "cust-1", role: "customer" } };
    const res = mockRes();

    await setBookingStatus(req, res);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(prismaMock.booking.update).not.toHaveBeenCalled();
  });

  it("does not let the assigned driver cancel the booking themselves", async () => {
    prismaMock.booking.findUnique.mockResolvedValue(assignedBooking);

    const req = { params: { id: "KC-1" }, body: { status: "Cancelled" }, user: { id: "driver-1", role: "driver" } };
    const res = mockRes();

    await setBookingStatus(req, res);

    expect(res.status).toHaveBeenCalledWith(403);
  });

  it("lets the assigned driver move Assigned -> In_Progress", async () => {
    prismaMock.booking.findUnique.mockResolvedValue(assignedBooking);
    prismaMock.booking.update.mockResolvedValue({ id: "KC-1", status: "In_Progress" });

    const req = { params: { id: "KC-1" }, body: { status: "In_Progress" }, user: { id: "driver-1", role: "driver" } };
    const res = mockRes();

    await setBookingStatus(req, res);

    expect(res.status).toHaveBeenCalledWith(200);
  });
});

describe("markBookingPaid — cash-on-completion", () => {
  const completedBooking = {
    id: "KC-1",
    status: "Completed",
    paymentStatus: "Unpaid",
    driverId: "driver-1",
    workers: [{ workerId: "worker-1" }],
  };

  it("rejects an invalid payment method before touching the database", async () => {
    const req = { params: { id: "KC-1" }, body: { method: "Bitcoin" }, user: { id: "driver-1", role: "driver" } };
    const res = mockRes();

    await markBookingPaid(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(prismaMock.booking.findUnique).not.toHaveBeenCalled();
  });

  it("rejects marking payment before the job is Completed", async () => {
    prismaMock.booking.findUnique.mockResolvedValue({ ...completedBooking, status: "In_Progress" });

    const req = { params: { id: "KC-1" }, body: { method: "Cash" }, user: { id: "driver-1", role: "driver" } };
    const res = mockRes();

    await markBookingPaid(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
  });

  it("rejects someone who didn't work the job (not driver, not crew, not admin)", async () => {
    prismaMock.booking.findUnique.mockResolvedValue(completedBooking);

    const req = { params: { id: "KC-1" }, body: { method: "Cash" }, user: { id: "stranger-1", role: "customer" } };
    const res = mockRes();

    await markBookingPaid(req, res);

    expect(res.status).toHaveBeenCalledWith(403);
  });

  it("lets the assigned driver record a cash payment", async () => {
    prismaMock.booking.findUnique.mockResolvedValue(completedBooking);
    prismaMock.booking.update.mockResolvedValue({ ...completedBooking, paymentStatus: "Paid", paymentMethod: "Cash" });

    const req = { params: { id: "KC-1" }, body: { method: "Cash" }, user: { id: "driver-1", role: "driver" } };
    const res = mockRes();

    await markBookingPaid(req, res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(prismaMock.booking.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ paymentStatus: "Paid", paymentMethod: "Cash" }) }),
    );
  });

  it("refuses to mark an already-paid booking paid again", async () => {
    prismaMock.booking.findUnique.mockResolvedValue({ ...completedBooking, paymentStatus: "Paid" });

    const req = { params: { id: "KC-1" }, body: { method: "Cash" }, user: { id: "driver-1", role: "driver" } };
    const res = mockRes();

    await markBookingPaid(req, res);

    expect(res.status).toHaveBeenCalledWith(409);
    expect(prismaMock.booking.update).not.toHaveBeenCalled();
  });
});

describe("assignBooking — can't reopen a finished booking", () => {
  it("refuses to assign a team to an already-Completed booking", async () => {
    prismaMock.booking.findUnique.mockResolvedValue({ id: "KC-1", status: "Completed" });

    const req = { params: { id: "KC-1" }, body: { workerIds: ["worker-1"], driverId: null }, user: { id: "admin-1", role: "admin" } };
    const res = mockRes();

    await assignBooking(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(prismaMock.booking.update).not.toHaveBeenCalled();
  });
});

describe("addReview — one review per person per booking", () => {
  const completedBooking = {
    id: "KC-1",
    status: "Completed",
    customerId: "cust-1",
    driverId: "driver-1",
    workers: [{ workerId: "worker-1" }],
  };

  it("blocks a second review of the same person for the same booking", async () => {
    prismaMock.booking.findUnique.mockResolvedValue(completedBooking);
    prismaMock.review.findFirst.mockResolvedValue({ id: "existing-review" });

    const req = {
      params: { id: "KC-1" },
      body: { toId: "driver-1", stars: 5, comment: "Great!" },
      user: { id: "cust-1" },
    };
    const res = mockRes();

    await addReview(req, res);

    expect(res.status).toHaveBeenCalledWith(409);
    expect(prismaMock.review.create).not.toHaveBeenCalled();
  });

  it("rejects a review for someone who wasn't on the job", async () => {
    prismaMock.booking.findUnique.mockResolvedValue(completedBooking);

    const req = {
      params: { id: "KC-1" },
      body: { toId: "not-on-this-job", stars: 5, comment: "Great!" },
      user: { id: "cust-1" },
    };
    const res = mockRes();

    await addReview(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
  });
});

describe("rescheduleBooking — move a booking before the job starts", () => {
  const future = (days) => new Date(Date.now() + days * 864e5).toISOString().slice(0, 10);
  const booking = {
    id: "KC-1",
    status: "Assigned",
    customerId: "cust-1",
    driverId: "driver-1",
    workers: [{ workerId: "worker-1" }],
    date: new Date(future(2)),
    time: "09:00",
  };
  const asCustomer = (body, id = "cust-1") => ({ params: { id: "KC-1" }, body, user: { id, role: "customer" } });

  it("rejects a missing time, a malformed time and a past date before touching the database", async () => {
    for (const body of [{ date: future(5) }, { date: future(5), time: "25:99" }, { date: "2020-01-01", time: "10:00" }]) {
      const res = mockRes();
      await rescheduleBooking(asCustomer(body), res);
      expect(res.status).toHaveBeenCalledWith(400);
    }
    expect(prismaMock.booking.findUnique).not.toHaveBeenCalled();
  });

  it("404s on an unknown booking and 403s for someone else's", async () => {
    prismaMock.booking.findUnique.mockResolvedValueOnce(null);
    const res404 = mockRes();
    await rescheduleBooking(asCustomer({ date: future(5), time: "10:00" }), res404);
    expect(res404.status).toHaveBeenCalledWith(404);

    prismaMock.booking.findUnique.mockResolvedValueOnce(booking);
    const res403 = mockRes();
    await rescheduleBooking(asCustomer({ date: future(5), time: "10:00" }, "someone-else"), res403);
    expect(res403.status).toHaveBeenCalledWith(403);
    expect(prismaMock.booking.update).not.toHaveBeenCalled();
  });

  it("does not allow rescheduling once the job is In Progress", async () => {
    prismaMock.booking.findUnique.mockResolvedValue({ ...booking, status: "In_Progress" });
    const res = mockRes();
    await rescheduleBooking(asCustomer({ date: future(5), time: "10:00" }), res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(prismaMock.booking.update).not.toHaveBeenCalled();
  });

  it("rejects 'rescheduling' to the date and time it already has", async () => {
    prismaMock.booking.findUnique.mockResolvedValue(booking);
    const res = mockRes();
    await rescheduleBooking(asCustomer({ date: future(2), time: "09:00" }), res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(prismaMock.booking.update).not.toHaveBeenCalled();
  });

  it("moves an Assigned booking and tells the driver, the crew and the admins", async () => {
    prismaMock.booking.findUnique.mockResolvedValue(booking);
    prismaMock.booking.update.mockResolvedValue({ ...booking, time: "10:00" });
    prismaMock.user.findMany.mockResolvedValue([{ id: "admin-1", phone: null }]);

    const res = mockRes();
    await rescheduleBooking(asCustomer({ date: future(5), time: "10:00" }), res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(prismaMock.booking.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { date: new Date(future(5)), time: "10:00" } }),
    );
    const notified = prismaMock.notification.createMany.mock.calls.flatMap((c) => c[0].data.map((n) => n.userId));
    expect(notified).toEqual(expect.arrayContaining(["driver-1", "worker-1", "admin-1"]));
  });
});

describe("dropJob — a partner backs out of an accepted job", () => {
  const job = {
    id: "KC-1",
    status: "Assigned",
    customerId: "cust-1",
    driverId: "driver-1",
    workers: [{ workerId: "worker-1" }, { workerId: "worker-2" }],
  };
  const asPartner = (id, role) => ({ params: { id: "KC-1" }, user: { id, role, name: "Partner" } });

  it("403s for a partner who is not on the job, and 404s for an unknown booking", async () => {
    prismaMock.booking.findUnique.mockResolvedValueOnce(null);
    const res404 = mockRes();
    await dropJob(asPartner("driver-1", "driver"), res404);
    expect(res404.status).toHaveBeenCalledWith(404);

    prismaMock.booking.findUnique.mockResolvedValueOnce(job);
    const res403 = mockRes();
    await dropJob(asPartner("driver-9", "driver"), res403);
    expect(res403.status).toHaveBeenCalledWith(403);

    prismaMock.booking.findUnique.mockResolvedValueOnce(job);
    const resW = mockRes();
    await dropJob(asPartner("worker-9", "worker"), resW);
    expect(resW.status).toHaveBeenCalledWith(403);
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });

  it("refuses once the job has started", async () => {
    prismaMock.booking.findUnique.mockResolvedValue({ ...job, status: "In_Progress" });
    const res = mockRes();
    await dropJob(asPartner("driver-1", "driver"), res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });

  it("frees a crew member's spot, blocks re-offering, keeps the job Assigned while others remain, and tells the customer and admins", async () => {
    prismaMock.booking.findUnique.mockResolvedValue(job);
    prismaMock.user.findMany.mockResolvedValue([{ id: "admin-1", phone: null }]);

    const res = mockRes();
    await dropJob(asPartner("worker-1", "worker"), res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(prismaMock.bookingWorker.deleteMany).toHaveBeenCalledWith({ where: { bookingId: "KC-1", workerId: "worker-1" } });
    expect(prismaMock.bookingDecline.upsert).toHaveBeenCalled();
    expect(prismaMock.booking.update).not.toHaveBeenCalled();
    const notified = [
      ...prismaMock.notification.create.mock.calls.map((c) => c[0].data.userId),
      ...prismaMock.notification.createMany.mock.calls.flatMap((c) => c[0].data.map((n) => n.userId)),
    ];
    expect(notified).toEqual(expect.arrayContaining(["cust-1", "admin-1"]));
  });

  it("clears the driver (and their live location) when the driver drops out", async () => {
    prismaMock.booking.findUnique.mockResolvedValue(job);
    const res = mockRes();
    await dropJob(asPartner("driver-1", "driver"), res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(prismaMock.booking.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "KC-1", driverId: "driver-1" },
        data: expect.objectContaining({ driverId: null, driverLat: null }),
      }),
    );
  });

  it("puts the booking back to Confirmed when the last partner drops out", async () => {
    prismaMock.booking.findUnique.mockResolvedValue({ ...job, driverId: null, workers: [{ workerId: "worker-1" }] });
    const res = mockRes();
    await dropJob(asPartner("worker-1", "worker"), res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(prismaMock.booking.update).toHaveBeenCalledWith({ where: { id: "KC-1" }, data: { status: "Confirmed" } });
  });
});
