import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const { sendWhatsApp } = require("../src/utils/whatsapp");

const KEYS = ["WHATSAPP_TOKEN", "WHATSAPP_PHONE_NUMBER_ID", "WHATSAPP_TEMPLATE_NAME", "WHATSAPP_TEMPLATE_LANGUAGE", "WHATSAPP_API_VERSION"];
let saved;

beforeEach(() => {
  saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
  KEYS.forEach((k) => delete process.env[k]);
  global.fetch = vi.fn().mockResolvedValue({ ok: true });
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  KEYS.forEach((k) => (saved[k] === undefined ? delete process.env[k] : (process.env[k] = saved[k])));
  vi.restoreAllMocks();
});

const configure = () => {
  process.env.WHATSAPP_TOKEN = "tok";
  process.env.WHATSAPP_PHONE_NUMBER_ID = "12345";
};
const sentBody = () => JSON.parse(global.fetch.mock.calls[0][1].body);

describe("sendWhatsApp (Meta Cloud API)", () => {
  it("only logs, and never calls the network, when it is not configured", async () => {
    await sendWhatsApp("0300-1112222", "Hello");
    expect(global.fetch).not.toHaveBeenCalled();
    expect(console.log).toHaveBeenCalledWith(expect.stringContaining("not configured"));
  });

  it("skips a phone number it cannot read", async () => {
    configure();
    await sendWhatsApp("12345", "Hello");
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it("sends the text as the single variable of the template, to the +92 number", async () => {
    configure();
    await sendWhatsApp("0300-1112222", "Booking rescheduled: KC-1 has moved.");

    const [url, init] = global.fetch.mock.calls[0];
    expect(url).toBe("https://graph.facebook.com/v23.0/12345/messages");
    expect(init.headers.Authorization).toBe("Bearer tok");
    expect(sentBody()).toMatchObject({
      messaging_product: "whatsapp",
      to: "+923001112222",
      type: "template",
      template: {
        name: "kaamconnect_update",
        language: { code: "en_US" },
        components: [{ type: "body", parameters: [{ type: "text", text: "Booking rescheduled: KC-1 has moved." }] }],
      },
    });
  });

  it("flattens line breaks and caps the length, which template variables require", async () => {
    configure();
    await sendWhatsApp("0300-1112222", `Line one\n\nLine   two\t${"x".repeat(2000)}`);
    const text = sentBody().template.components[0].parameters[0].text;
    expect(text).not.toMatch(/[\n\t]/);
    expect(text).not.toMatch(/ {2,}/);
    expect(text.length).toBeLessThanOrEqual(900);
  });

  it("sends Meta's hello_world template with no variables, for testing the connection", async () => {
    configure();
    process.env.WHATSAPP_TEMPLATE_NAME = "hello_world";
    await sendWhatsApp("0300-1112222", "ignored");
    expect(sentBody().template).toEqual({ name: "hello_world", language: { code: "en_US" } });
  });

  it("honours a custom template name, language and API version", async () => {
    configure();
    Object.assign(process.env, { WHATSAPP_TEMPLATE_NAME: "my_tpl", WHATSAPP_TEMPLATE_LANGUAGE: "en", WHATSAPP_API_VERSION: "v99.0" });
    await sendWhatsApp("0300-1112222", "Hi");
    expect(global.fetch.mock.calls[0][0]).toContain("/v99.0/");
    expect(sentBody().template).toMatchObject({ name: "my_tpl", language: { code: "en" } });
  });

  it("never throws when Meta rejects the message or the network fails", async () => {
    configure();
    global.fetch.mockResolvedValueOnce({ ok: false, status: 400, text: async () => '{"error":"bad"}' });
    await expect(sendWhatsApp("0300-1112222", "Hi")).resolves.toBeUndefined();
    global.fetch.mockRejectedValueOnce(new Error("network down"));
    await expect(sendWhatsApp("0300-1112222", "Hi")).resolves.toBeUndefined();
    expect(console.error).toHaveBeenCalledTimes(2);
  });
});
