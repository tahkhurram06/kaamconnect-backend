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

module.exports = { toE164 };
