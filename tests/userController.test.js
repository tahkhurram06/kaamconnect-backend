import { describe, it, expect, vi, beforeEach } from "vitest";
import { installPrismaMock, mockRes } from "./helpers/mockPrisma";

const prismaMock = require("../src/config/prisma");
const bcrypt = require("bcrypt");
const { updateUser, deleteMyAccount } = require("../src/controllers/userController");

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

describe("updateUser — gender is locked once a partner is verified", () => {
  const partner = { id: "u1", role: "worker" };
  const stored = (over) => prismaMock.user.findUnique.mockResolvedValue({ role: "worker", gender: "female", verification: { status: "Verified" }, ...over });

  it("refuses to change a verified partner's gender", async () => {
    stored();
    const res = mockRes();
    await updateUser(req({ gender: "male" }, partner), res);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });

  it("allows saving the profile when the gender is unchanged (the form always sends it)", async () => {
    stored();
    const res = mockRes();
    await updateUser(req({ gender: "female", name: "New Name" }, partner), res);

    expect(res.status).toHaveBeenCalledWith(200);
  });

  it("treats empty and missing gender as the same, so no false lock", async () => {
    stored({ gender: null });
    const res = mockRes();
    await updateUser(req({ gender: "" }, partner), res);

    expect(res.status).toHaveBeenCalledWith(200);
  });

  it("lets a partner change gender before they are verified", async () => {
    for (const status of ["Pending", "Rejected", "Not_Submitted", undefined]) {
      stored({ verification: status ? { status } : null });
      const res = mockRes();
      await updateUser(req({ gender: "male" }, partner), res);
      expect(res.status).toHaveBeenCalledWith(200);
    }
  });

  it("does not lock customers", async () => {
    stored({ role: "customer" });
    const res = mockRes();
    await updateUser(req({ gender: "male" }, { id: "u1", role: "customer" }), res);

    expect(res.status).toHaveBeenCalledWith(200);
  });

  it("lets an admin correct a verified partner's gender", async () => {
    stored();
    const res = mockRes();
    await updateUser(req({ gender: "male" }, { id: "admin-1", role: "admin" }), res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(prismaMock.user.findUnique).not.toHaveBeenCalled();
  });
});

describe("deleteMyAccount — self-service account deletion", () => {
  const hash = bcrypt.hashSync("right-password", 4);
  const stored = (role = "customer") => ({ id: "u1", role, passwordHash: hash });
  const del = (body, role = "customer") => ({ body, user: { id: "u1", role } });
  beforeEach(() => {
    prismaMock.$transaction.mockImplementation((cb) => cb(prismaMock));
    prismaMock.booking.count.mockResolvedValue(0);
  });

  it("needs the password, and rejects a wrong one, without deleting anything", async () => {
    const none = mockRes();
    await deleteMyAccount(del({}), none);
    expect(none.status).toHaveBeenCalledWith(400);

    prismaMock.user.findUnique.mockResolvedValue(stored());
    const wrong = mockRes();
    await deleteMyAccount(del({ password: "nope" }), wrong);
    expect(wrong.status).toHaveBeenCalledWith(403); // never 401: that logs the user out
    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });

  it("does not let an admin delete their account this way", async () => {
    const res = mockRes();
    await deleteMyAccount(del({ password: "right-password" }, "admin"), res);
    expect(res.status).toHaveBeenCalledWith(403);
    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });

  it("refuses while the customer still has live bookings, and the crew while they have unfinished jobs", async () => {
    prismaMock.booking.count.mockResolvedValue(2);
    for (const role of ["customer", "worker", "driver"]) {
      prismaMock.user.findUnique.mockResolvedValue(stored(role));
      const res = mockRes();
      await deleteMyAccount(del({ password: "right-password" }, role), res);
      expect(res.status).toHaveBeenCalledWith(409);
    }
    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });

  it("wipes personal details and ID documents, and locks the account", async () => {
    prismaMock.user.findUnique.mockResolvedValue(stored());
    const res = mockRes();
    await deleteMyAccount(del({ password: "right-password" }), res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(prismaMock.verification.deleteMany).toHaveBeenCalledWith({ where: { userId: "u1" } });
    expect(prismaMock.savedAddress.deleteMany).toHaveBeenCalled();
    expect(prismaMock.notification.deleteMany).toHaveBeenCalled();
    const data = prismaMock.user.update.mock.calls[0][0].data;
    expect(data).toMatchObject({
      name: "Deleted user",
      email: "deleted-u1@deleted.invalid",
      phone: null,
      address: null,
      profileImage: null,
      blocked: true,
      available: false,
    });
    // the old password must no longer work
    expect(await bcrypt.compare("right-password", data.passwordHash)).toBe(false);
  });
});
