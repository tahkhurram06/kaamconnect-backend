const twilio = require("twilio");

const client =
  process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN
    ? twilio(process.env.TWILIO_ACCOUNT_SID, process.env.TWILIO_AUTH_TOKEN)
    : null;

// numbers in the DB are saved in local Pakistani format (e.g. "0300-1112222"
// or "03001112222"); Twilio needs E.164 ("+923001112222"). Anything already
// in international format, or in a shape we don't recognise, is left alone
// rather than guessed at.
function toE164(phone) {
  if (!phone) return null;
  const digits = phone.replace(/[^\d+]/g, "");
  if (digits.startsWith("+")) return digits;
  if (digits.startsWith("0")) return `+92${digits.slice(1)}`;
  if (digits.startsWith("92")) return `+${digits}`;
  return null;
}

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

module.exports = { sendSms, toE164 };
