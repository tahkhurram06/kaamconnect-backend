import { describe, it, expect, beforeEach } from "vitest";
import { installPrismaMock, mockRes } from "./helpers/mockPrisma";

const prismaMock = require("../src/config/prisma");
const { updateItem } = require("../src/controllers/itemController");

beforeEach(() => {
  installPrismaMock(prismaMock);
});

describe("updateItem — damage report review is admin-only", () => {
  it("blocks a non-admin from setting a damage status, before touching the database", async () => {
    const req = {
      params: { id: "item-1" },
      body: { damageStatus: "Resolved" },
      user: { id: "driver-1", role: "driver" },
    };
    const res = mockRes();

    await updateItem(req, res);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(prismaMock.item.findUnique).not.toHaveBeenCalled();
    expect(prismaMock.item.update).not.toHaveBeenCalled();
  });

  it("rejects an invalid damage status value, admin or not", async () => {
    const req = {
      params: { id: "item-1" },
      body: { damageStatus: "Wrecked" },
      user: { id: "admin-1", role: "admin" },
    };
    const res = mockRes();

    await updateItem(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
  });

  it("lets an admin set a valid damage status", async () => {
    prismaMock.item.findUnique.mockResolvedValue({
      id: "item-1",
      bookingId: "KC-1",
      stage: "Not_Packed",
      damageStatus: "Reported",
    });
    prismaMock.item.update.mockResolvedValue({
      id: "item-1",
      bookingId: "KC-1",
      stage: "Not_Packed",
      damageStatus: "Resolved",
    });

    const req = {
      params: { id: "item-1" },
      body: { damageStatus: "Resolved" },
      user: { id: "admin-1", role: "admin" },
    };
    const res = mockRes();

    await updateItem(req, res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(prismaMock.item.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ damageStatus: "Resolved" }) }),
    );
  });
});
