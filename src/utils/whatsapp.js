const { toE164 } = require("./phone");

// WhatsApp via Meta's own Cloud API (no middleman).
//
// WhatsApp only lets a business start a conversation with a pre-approved
// *template*, so every alert goes out as one generic template with a single
// {{1}} variable that carries the message text, e.g. a template whose body is:
//
//   KaamConnect update: {{1}} Please open the KaamConnect app for details.
//
// Create it once in WhatsApp Manager (category: Utility) and put its name in
// WHATSAPP_TEMPLATE_NAME. Meta's built-in "hello_world" template takes no
// variables, so it can be used to prove the connection works before your own
// template is approved: the message is then just "Hello World".
//
// Off by default, like Resend and Sentry: without WHATSAPP_TOKEN and
// WHATSAPP_PHONE_NUMBER_ID it only logs what it would have sent, and it never
// throws, so a WhatsApp problem can never break a booking.

const DEFAULT_TEMPLATE = "kaamconnect_update";
const DEFAULT_LANGUAGE = "en_US";
const DEFAULT_API_VERSION = "v23.0";
const MAX_VARIABLE_LENGTH = 900;

// Template variables can't hold line breaks, tabs or long runs of spaces.
function toTemplateText(text) {
  const flat = String(text ?? "").replace(/\s+/g, " ").trim();
  return flat.length > MAX_VARIABLE_LENGTH ? `${flat.slice(0, MAX_VARIABLE_LENGTH - 1)}…` : flat;
}

async function sendWhatsApp(phone, text) {
  // read config per call (not at load) so it can be changed without a restart
  const token = process.env.WHATSAPP_TOKEN;
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  const to = toE164(phone);

  if (!token || !phoneNumberId) {
    console.log(`[whatsapp] WhatsApp not configured. Would message ${to || phone}: ${text}`);
    return;
  }
  if (!to) {
    console.log(`[whatsapp] Unrecognised phone number format, not sending: ${phone}`);
    return;
  }

  const templateName = process.env.WHATSAPP_TEMPLATE_NAME || DEFAULT_TEMPLATE;
  const template = {
    name: templateName,
    language: { code: process.env.WHATSAPP_TEMPLATE_LANGUAGE || DEFAULT_LANGUAGE },
  };
  if (templateName !== "hello_world") {
    template.components = [{ type: "body", parameters: [{ type: "text", text: toTemplateText(text) }] }];
  }

  const version = process.env.WHATSAPP_API_VERSION || DEFAULT_API_VERSION;
  try {
    const res = await fetch(`https://graph.facebook.com/${version}/${phoneNumberId}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to, // international format with "+", as Meta recommends
        type: "template",
        template,
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      console.error(`WHATSAPP SEND ERROR: ${res.status} ${detail.slice(0, 300)}`);
    }
  } catch (error) {
    console.error("WHATSAPP SEND ERROR:", error.message);
  }
}

module.exports = { sendWhatsApp };
