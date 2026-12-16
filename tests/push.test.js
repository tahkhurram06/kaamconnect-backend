import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { installPrismaMock, mockRes } from "./helpers/mockPrisma";

const prismaMock = require("../src/config/prisma");
const { sendPush, deps } = require("../src/utils/push");
const webpush = {};
const { alertPartnersOfJob } = require("../src/utils/jobAlerts");
const { getPublicKey, subscribe, unsubscribe } = require("../src/controllers/pushController");

const KEYS = ["VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY", "VAPID_SUBJECT"];
let saved;

beforeEach(() => {
  installPrismaMock(prismaMock);
  saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
  KEYS.forEach((k) => delete process.env[k]);
  webpush.setVapidDetails = vi.fn();
  webpush.sendNotification = vi.fn().mockResolvedValue({});
  deps.webpush = webpush;
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  KEYS.forEach((k) => (saved[k] === undefined ? delete process.env[k] : (process.env[k] = saved[k])));
  vi.restoreAllMocks();
});

const configure = () => {
  process.env.VAPID_PUBLIC_KEY = "pub";
  process.env.VAPID_PRIVATE_KEY = "priv";
};
const sub = (n) => ({ endpoint: `https://push.example/${n}`, p256dh: "k", auth: "a" });

describe("sendPush", () => {
  it("does nothing, and never touches the database, when VAPID keys are not set", async () => {
    await sendPush(["u1"], { title: "T", body: "B" });
    expect(prismaMock.pushSubscription.findMany).not.toHaveBeenCalled();
    expect(webpush.sendNotification).not.toHaveBeenCalled();
  });

  it("sends to every subscribed browser of the users, with title, body and link", async () => {
    configure();
    prismaMock.pushSubscription.findMany.mockResolvedValue([sub(1), sub(2)]);
    await sendPush(["u1", "u1", "u2"], { title: "New job", body: "Open it", url: "/worker" });

    expect(prismaMock.pushSubscription.findMany).toHaveBeenCalledWith({ where: { userId: { in: ["u1", "u2"] } } });
    expect(webpush.sendNotification).toHaveBeenCalledTimes(2);
    const payload = JSON.parse(webpush.sendNotification.mock.calls[0][1]);
    expect(payload).toEqual({ title: "New job", body: "Open it", url: "/worker" });
  });

  it("forgets a subscription the push service says is gone (410), but keeps it on other errors", async () => {
    configure();
    prismaMock.pushSubscription.findMany.mockResolvedValue([sub(1), sub(2)]);
    webpush.sendNotification
      .mockRejectedValueOnce(Object.assign(new Error("gone"), { statusCode: 410 }))
      .mockRejectedValueOnce(Object.assign(new Error("busy"), { statusCode: 500 }));
    await sendPush(["u1"], { title: "T", body: "B" });

    expect(prismaMock.pushSubscription.deleteMany).toHaveBeenCalledTimes(1);
    expect(prismaMock.pushSubscription.deleteMany).toHaveBeenCalledWith({ where: { endpoint: "https://push.example/1" } });
  });

  it("never throws, even if the database fails", async () => {
    configure();
    prismaMock.pushSubscription.findMany.mockRejectedValue(new Error("db down"));
    await expect(sendPush(["u1"], { title: "T", body: "B" })).resolves.toBeUndefined();
  });
});

describe("alertPartnersOfJob", () => {
  const job = { id: "KC-9", houseSize: "2 Bedrooms", pickup: "Gulshan, Karachi", dropoff: "DHA, Karachi", date: new Date("2026-12-20"), femaleOnly: false };
  const areaOf = (a) => a.split(",")[0];

  it("targets only verified, available, unblocked partners who have not declined, by the roles the job needs", async () => {
    prismaMock.user.findMany.mockResolvedValue([]);
    await alertPartnersOfJob(job, { driver: true, crew: true, title: "New job available", areaOf });

    const where = prismaMock.user.findMany.mock.calls[0][0].where;
    expect(where).toMatchObject({
      blocked: false,
      available: true,
      verification: { is: { status: "Verified" } },
      declinedBookings: { none: { bookingId: "KC-9" } },
      OR: [{ role: "driver" }, { role: "worker" }],
    });
  });

  it("restricts crew to women for female-only jobs", async () => {
    prismaMock.user.findMany.mockResolvedValue([]);
    await alertPartnersOfJob({ ...job, femaleOnly: true }, { driver: false, crew: true, title: "T", areaOf });
    expect(prismaMock.user.findMany.mock.calls[0][0].where.OR).toEqual([{ role: "worker", gender: "female" }]);
  });

  it("does not look anyone up when the job needs neither a driver nor crew", async () => {
    await alertPartnersOfJob(job, { driver: false, crew: false, title: "T", areaOf });
    expect(prismaMock.user.findMany).not.toHaveBeenCalled();
  });

  it("creates in-app notifications with only the area (not the full address) and pushes each role to its dashboard", async () => {
    configure();
    prismaMock.user.findMany.mockResolvedValue([{ id: "d1", role: "driver" }, { id: "w1", role: "worker" }]);
    prismaMock.pushSubscription.findMany.mockResolvedValue([sub(1)]);
    await alertPartnersOfJob(job, { driver: true, crew: true, title: "New job available", areaOf });

    const rows = prismaMock.notification.createMany.mock.calls[0][0].data;
    expect(rows.map((r) => r.userId)).toEqual(["d1", "w1"]);
    expect(rows[0].body).toContain("Gulshan to DHA");
    expect(rows[0].body).not.toContain("Karachi");
    const urls = webpush.sendNotification.mock.calls.map((c) => JSON.parse(c[1]).url);
    expect(urls).toEqual(["/driver", "/worker"]);
  });

  it("never throws", async () => {
    prismaMock.user.findMany.mockRejectedValue(new Error("db down"));
    await expect(alertPartnersOfJob(job, { driver: true, crew: false, title: "T", areaOf })).resolves.toBeUndefined();
  });
});

describe("push endpoints", () => {
  const goodBody = { endpoint: "https://fcm.example/abc", keys: { p256dh: "k", auth: "a" } };

  it("public-key returns the key, or null when push is not configured", () => {
    const off = mockRes();
    getPublicKey({}, off);
    expect(off.body).toEqual({ publicKey: null });

    process.env.VAPID_PUBLIC_KEY = "pub";
    const on = mockRes();
    getPublicKey({}, on);
    expect(on.body).toEqual({ publicKey: "pub" });
  });

  it("subscribe rejects malformed or non-https subscriptions", async () => {
    for (const body of [{}, { endpoint: "http://x", keys: { p256dh: "k", auth: "a" } }, { endpoint: "https://x", keys: {} }]) {
      const res = mockRes();
      await subscribe({ user: { id: "u1" }, body }, res);
      expect(res.status).toHaveBeenCalledWith(400);
    }
    expect(prismaMock.pushSubscription.upsert).not.toHaveBeenCalled();
  });

  it("subscribe saves by endpoint and moves it to whoever is logged in", async () => {
    const res = mockRes();
    await subscribe({ user: { id: "u2" }, body: goodBody }, res);
    expect(res.status).toHaveBeenCalledWith(201);
    expect(prismaMock.pushSubscription.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ where: { endpoint: goodBody.endpoint }, update: expect.objectContaining({ userId: "u2" }) }),
    );
  });

  it("unsubscribe only removes the caller's own subscription", async () => {
    const res = mockRes();
    await unsubscribe({ user: { id: "u1" }, body: { endpoint: goodBody.endpoint } }, res);
    expect(prismaMock.pushSubscription.deleteMany).toHaveBeenCalledWith({ where: { endpoint: goodBody.endpoint, userId: "u1" } });
  });
});
