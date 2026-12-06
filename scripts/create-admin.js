// One-off CLI to provision a real admin account. Run it once per admin you need:
//   node scripts/create-admin.js "Admin Name" admin@example.com "a-strong-password"
// Admin accounts are never created through public signup (see authController.js),
// so this is the only supported way to get a working admin login.
const bcrypt = require("bcrypt");
const prisma = require("../src/config/prisma.js");

async function main() {
  const [name, email, password] = process.argv.slice(2);
  if (!name || !email || !password) {
    console.error('Usage: node scripts/create-admin.js "Admin Name" admin@example.com "password"');
    process.exit(1);
  }
  if (password.length < 6) {
    console.error("Password must be at least 6 characters.");
    process.exit(1);
  }

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    console.error(`A user with email ${email} already exists (role: ${existing.role}).`);
    process.exit(1);
  }

  const passwordHash = await bcrypt.hash(password, 10);
  const admin = await prisma.user.create({
    data: { name, email, passwordHash, role: "admin" },
  });
  console.log(`Created admin ${admin.email} (id: ${admin.id}). Log in at /login with this email and password.`);
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
