const twilio = require("twilio");
const { toE164 } = require("./phone");

const client =
  process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN
    ? twilio(process.env.TWILIO_ACCOUNT_SID, process.env.TWILIO_AUTH_TOKEN)
    : null;

// WhatsApp rides over Twilio's regular Messaging API, just with both numbers
// prefixed "whatsapp:" — TWILIO_WHATSAPP_FROM should already include that
// prefix (Twilio's own console shows it that way, e.g. "whatsapp:+14155238886"
// for the sandbox). Unlike SMS to Pakistani numbers, this has no PTA
// sender-ID registration step: it runs over Meta's network, not the carriers.
async function sendWhatsApp(phone, body) {
  const to = toE164(phone);
  if (!client || !process.env.TWILIO_WHATSAPP_FROM) {
    console.log(`[whatsapp] Twilio WhatsApp not configured. Would message ${to || phone}: ${body}`);
    return;
  }
  if (!to) {
    console.log(`[whatsapp] Unrecognised phone number format, not sending: ${phone}`);
    return;
  }
  try {
    await client.messages.create({
      to: `whatsapp:${to}`,
      from: process.env.TWILIO_WHATSAPP_FROM,
      body,
    });
  } catch (error) {
    console.error("WHATSAPP SEND ERROR:", error.message);
  }
}

module.exports = { sendWhatsApp };
