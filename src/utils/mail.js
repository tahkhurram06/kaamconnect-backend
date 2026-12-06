const { Resend } = require("resend");

const resend = process.env.RESEND_API_KEY ? new Resend(process.env.RESEND_API_KEY) : null;

async function sendPasswordResetEmail(to, resetUrl) {
  if (!resend) {
    // no API key configured yet: log instead of failing, so local dev still works
    console.log(`[mail] RESEND_API_KEY not set. Reset link for ${to}: ${resetUrl}`);
    return;
  }
  await resend.emails.send({
    from: process.env.RESEND_FROM || "KaamConnect <onboarding@resend.dev>",
    to,
    subject: "Reset your KaamConnect password",
    html: `
      <p>We received a request to reset your KaamConnect password.</p>
      <p><a href="${resetUrl}">Click here to choose a new password</a>. This link expires in 15 minutes.</p>
      <p>If you didn't ask for this, you can ignore this email.</p>
    `,
  });
}

module.exports = { sendPasswordResetEmail };
