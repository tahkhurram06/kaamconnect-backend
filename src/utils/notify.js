const prisma = require("../config/prisma");
const whatsapp = require("./whatsapp");
const push = require("./push");

// tapping a push about a booking should open that booking
const linkFor = (text) => {
  const id = /KC-\d+/.exec(text);
  return id ? `/booking/${id[0]}` : "/notifications";
};

// Creates the in-app notification (unchanged behaviour) and, when the
// recipient has a phone number, also messages them on WhatsApp — for the
// handful of time-sensitive events (a new assignment, a cancellation) where
// someone not actively looking at the app still needs to know right away.
async function notify(userId, title, body) {
  await prisma.notification.create({ data: { userId, title, body } });
  push.sendPush([userId], { title, body, url: linkFor(body) }); // fire and forget: never throws
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { phone: true } });
  if (user?.phone) await whatsapp.sendWhatsApp(user.phone, `${title}: ${body}`);
}

async function notifyMany(userIds, title, body) {
  const ids = [...new Set(userIds.filter(Boolean))];
  if (!ids.length) return;
  await prisma.notification.createMany({ data: ids.map((userId) => ({ userId, title, body })) });
  push.sendPush(ids, { title, body, url: linkFor(body) });
  const users = await prisma.user.findMany({ where: { id: { in: ids } }, select: { phone: true } });
  await Promise.all(
    users.filter((u) => u.phone).map((u) => whatsapp.sendWhatsApp(u.phone, `${title}: ${body}`)),
  );
}

module.exports = { notify, notifyMany };
