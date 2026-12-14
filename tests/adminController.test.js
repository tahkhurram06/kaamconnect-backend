import { describe, it, expect, beforeEach } from "vitest";
import { installPrismaMock, mockRes } from "./helpers/mockPrisma";

const prismaMock = require("../src/config/prisma");
const { markNotificationRead, getAllMessages } = require("../src/controllers/adminController");

beforeEach(() => {
  installPrismaMock(prismaMock);
});

describe("getAllMessages — contact form inbox", () => {
  it("returns contact messages newest first", async () => {
    const rows = [{ id: "m2", name: "B", email: "b@x.com", message: "later" }];
    prismaMock.message.findMany.mockResolvedValue(rows);

    const res = mockRes();
    await getAllMessages({}, res);

    expect(prismaMock.message.findMany).toHaveBeenCalledWith({ orderBy: { createdAt: "desc" } });
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.body).toEqual({ count: 1, messages: rows });
  });
});

describe("markNotificationRead — can only mark your own notifications", () => {
  it("404s when the notification doesn't exist", async () => {
    prismaMock.notification.findUnique.mockResolvedValue(null);

    const req = { params: { id: "notif-1" }, user: { id: "user-1" } };
    const res = mockRes();

    await markNotificationRead(req, res);

    expect(res.status).toHaveBeenCalledWith(404);
  });

  it("blocks marking someone else's notification as read", async () => {
    prismaMock.notification.findUnique.mockResolvedValue({ id: "notif-1", userId: "owner-1", read: false });

    const req = { params: { id: "notif-1" }, user: { id: "attacker-1" } };
    const res = mockRes();

    await markNotificationRead(req, res);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(prismaMock.notification.update).not.toHaveBeenCalled();
  });

  it("lets the owner mark their own notification as read", async () => {
    prismaMock.notification.findUnique.mockResolvedValue({ id: "notif-1", userId: "owner-1", read: false });
    prismaMock.notification.update.mockResolvedValue({ id: "notif-1", userId: "owner-1", read: true });

    const req = { params: { id: "notif-1" }, user: { id: "owner-1" } };
    const res = mockRes();

    await markNotificationRead(req, res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(prismaMock.notification.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { read: true } }),
    );
  });
});
