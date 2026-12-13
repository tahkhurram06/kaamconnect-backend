const prisma = require("../config/prisma");
const sms = require("./sms");

// Creates the in-app notification (unchanged behaviour) and, when the
// recipient has a phone number, also texts them — SMS is for the handful of
// time-sensitive events (a new assignment, a cancellation) where someone not
// actively looking at the app still needs to know right away.
async function notify(userId, title, body) {
  await prisma.notification.create({ data: { userId, title, body } });
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { phone: true } });
  if (user?.phone) await sms.sendSms(user.phone, `KaamConnect — ${title}: ${body}`);
}

async function notifyMany(userIds, title, body) {
  const ids = [...new Set(userIds.filter(Boolean))];
  if (!ids.length) return;
  await prisma.notification.createMany({ data: ids.map((userId) => ({ userId, title, body })) });
  const users = await prisma.user.findMany({ where: { id: { in: ids } }, select: { phone: true } });
  await Promise.all(
    users.filter((u) => u.phone).map((u) => sms.sendSms(u.phone, `KaamConnect — ${title}: ${body}`)),
  );
}

module.exports = { notify, notifyMany };
