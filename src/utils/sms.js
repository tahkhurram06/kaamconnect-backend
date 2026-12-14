const twilio = require("twilio");
const { toE164 } = require("./phone");

// Paused: sending plain SMS to Pakistani numbers from an international Twilio
// account runs into PTA sender-ID registration requirements (carrier
// pre-approval, 2-4 weeks, real fees), separate from and in addition to
// Twilio's own account costs. notify.js uses ./whatsapp instead, which has no
// such carrier-level registration step. Kept here, working and untouched, in
// case sender-ID registration happens later and plain SMS gets wired back in.
const client =
  process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN
    ? twilio(process.env.TWILIO_ACCOUNT_SID, process.env.TWILIO_AUTH_TOKEN)
    : null;

// SMS is a nice-to-have on top of the in-app notification, never the only
// way an event reaches someone, so a missing Twilio config, an unrecognised
// phone number, or Twilio itself being down all just log and move on —
// never throw, since that would break the booking action that triggered it.
async function sendSms(phone, body) {
  const to = toE164(phone);
  if (!client || !process.env.TWILIO_PHONE_NUMBER) {
    console.log(`[sms] Twilio not configured. Would text ${to || phone}: ${body}`);
    return;
  }
  if (!to) {
    console.log(`[sms] Unrecognised phone number format, not sending: ${phone}`);
    return;
  }
  try {
    await client.messages.create({ to, from: process.env.TWILIO_PHONE_NUMBER, body });
  } catch (error) {
    console.error("SMS SEND ERROR:", error.message);
  }
}

module.exports = { sendSms };
