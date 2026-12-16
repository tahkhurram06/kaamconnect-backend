// held in an object so tests can swap the library (a CJS require can't be mocked here)
const deps = { webpush: require("web-push") };
const prisma = require("../config/prisma");

// Browser push notifications (Web Push + VAPID): a pop-up on the user's phone or
// computer even when KaamConnect isn't open. Free, no third-party account.
//
// Off by default like Resend and Sentry: without VAPID_PUBLIC_KEY and
// VAPID_PRIVATE_KEY nothing is sent and nothing breaks. sendPush never throws,
// so a push problem can never fail a booking.
//
// Generate keys once with:  npx web-push generate-vapid-keys

// The push services (Google, Mozilla, Apple) want to know who is sending. A site
// URL is enough, so no personal email address is shared with them.
const DEFAULT_SUBJECT = "https://kaamconnect-frontend.vercel.app";

function configured() {
  const publicKey = process.env.VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  if (!publicKey || !privateKey) return false;
  const subject = process.env.VAPID_SUBJECT || DEFAULT_SUBJECT;
  try {
    deps.webpush.setVapidDetails(subject, publicKey, privateKey);
    return true;
  } catch (error) {
    console.error("PUSH CONFIG ERROR:", error.message);
    return false;
  }
}

// Sends {title, body, url} to every browser the given users have subscribed.
async function sendPush(userIds, { title, body, url = "/notifications" }) {
  try {
    if (!configured()) return;
    const ids = [...new Set((userIds || []).filter(Boolean))];
    if (!ids.length) return;

    const subs = await prisma.pushSubscription.findMany({ where: { userId: { in: ids } } });
    const payload = JSON.stringify({ title, body, url });

    await Promise.all(
      subs.map(async (s) => {
        try {
          await deps.webpush.sendNotification(
            { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
            payload,
            { TTL: 60 * 60 * 24, urgency: "high", timeout: 8000 },
          );
        } catch (error) {
          // 404/410 = the browser unsubscribed or the app was uninstalled: forget it
          if (error.statusCode === 404 || error.statusCode === 410) {
            await prisma.pushSubscription.deleteMany({ where: { endpoint: s.endpoint } });
          } else {
            console.error("PUSH SEND ERROR:", error.statusCode || "", error.message);
          }
        }
      }),
    );
  } catch (error) {
    console.error("PUSH ERROR:", error.message);
  }
}

module.exports = { sendPush, deps };
