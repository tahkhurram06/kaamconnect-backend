import { describe, it, expect, vi, beforeEach } from "vitest";
import { installPrismaMock, mockRes } from "./helpers/mockPrisma";

const prismaMock = require("../src/config/prisma");
const { updateUser } = require("../src/controllers/userController");

beforeEach(() => {
  installPrismaMock(prismaMock);
  prismaMock.user.update = vi.fn().mockResolvedValue({ id: "u1", passwordHash: "x" });
});

const req = (body, user = { id: "u1", role: "customer" }) => ({ params: { id: "u1" }, user, body });

describe("updateUser — phone number", () => {
  it("rejects a malformed phone number before touching the database", async () => {
    const res = mockRes();
    await updateUser(req({ phone: "12345" }), res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });

  it("accepts a valid Pakistani mobile number, with or without the dash", async () => {
    for (const phone of ["0300-1234567", "03001234567"]) {
      const res = mockRes();
      await updateUser(req({ phone }), res);
      expect(res.status).toHaveBeenCalledWith(200);
    }
  });

  it("still lets someone update other fields without sending a phone", async () => {
    const res = mockRes();
    await updateUser(req({ name: "New Name" }), res);

    expect(res.status).toHaveBeenCalledWith(200);
  });

  it("still blocks updating someone else's profile", async () => {
    const res = mockRes();
    await updateUser(req({ name: "X" }, { id: "other", role: "customer" }), res);

    expect(res.status).toHaveBeenCalledWith(403);
  });
});
