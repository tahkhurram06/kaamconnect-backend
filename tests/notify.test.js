import { describe, it, expect, vi, beforeEach } from "vitest";
import { installPrismaMock } from "./helpers/mockPrisma";

const prismaMock = require("../src/config/prisma");

const whatsappModule = require("../src/utils/whatsapp");
whatsappModule.sendWhatsApp = vi.fn();

const { notify, notifyMany } = require("../src/utils/notify");

beforeEach(() => {
  installPrismaMock(prismaMock);
  whatsappModule.sendWhatsApp = vi.fn();
});

describe("notify — single recipient", () => {
  it("always creates the in-app notification", async () => {
    prismaMock.user.findUnique.mockResolvedValue(null);

    await notify("user-1", "Title", "Body");

    expect(prismaMock.notification.create).toHaveBeenCalledWith({
      data: { userId: "user-1", title: "Title", body: "Body" },
    });
  });

  it("messages the recipient on WhatsApp when they have a phone number", async () => {
    prismaMock.user.findUnique.mockResolvedValue({ phone: "0300-1112222" });

    await notify("user-1", "New assignment", "You were assigned to KC-1.");

    expect(whatsappModule.sendWhatsApp).toHaveBeenCalledWith(
      "0300-1112222",
      expect.stringContaining("You were assigned to KC-1."),
    );
  });

  it("skips WhatsApp entirely when the recipient has no phone on file", async () => {
    prismaMock.user.findUnique.mockResolvedValue({ phone: null });

    await notify("user-1", "Title", "Body");

    expect(whatsappModule.sendWhatsApp).not.toHaveBeenCalled();
  });
});

describe("notifyMany — multiple recipients", () => {
  it("does nothing for an empty or all-falsy list", async () => {
    await notifyMany([null, undefined], "Title", "Body");

    expect(prismaMock.notification.createMany).not.toHaveBeenCalled();
  });

  it("de-duplicates ids before creating notifications or messaging on WhatsApp", async () => {
    prismaMock.user.findMany.mockResolvedValue([{ phone: "0300-1112222" }]);

    await notifyMany(["user-1", "user-1"], "Title", "Body");

    expect(prismaMock.notification.createMany).toHaveBeenCalledWith({
      data: [{ userId: "user-1", title: "Title", body: "Body" }],
    });
    expect(whatsappModule.sendWhatsApp).toHaveBeenCalledTimes(1);
  });

  it("only messages the recipients who have a phone number", async () => {
    prismaMock.user.findMany.mockResolvedValue([{ phone: "0300-1112222" }, { phone: null }]);

    await notifyMany(["user-1", "user-2"], "Title", "Body");

    expect(whatsappModule.sendWhatsApp).toHaveBeenCalledTimes(1);
    expect(whatsappModule.sendWhatsApp).toHaveBeenCalledWith("0300-1112222", expect.any(String));
  });
});
