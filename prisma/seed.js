const { PrismaClient } = require('../src/generated/prisma');
const prisma = new PrismaClient();

const defaultServices = [
  { id: 'loading', name: 'Loading', price: 2500, active: true, desc: 'Careful loading of furniture, appliances and boxes onto the vehicle.' },
  { id: 'unloading', name: 'Unloading', price: 2500, active: true, desc: 'Unloading and placing items at your new home.' },
  { id: 'packing', name: 'Packing', price: 4000, active: true, desc: 'Professional packing with bubble wrap, boxes and labels.' },
  { id: 'unpacking', name: 'Unpacking', price: 3000, active: true, desc: 'Unpacking boxes and arranging items room by room.' },
  { id: 'labour', name: 'Labour', price: 1800, active: true, desc: 'Verified daily-wage crew members, charged per person.' },
  { id: 'transport', name: 'Transport', price: 4000, active: true, desc: 'Suzuki, Mazda, Shehzore or truck. Base fare plus per-km charge.' },
];

async function main() {
  for (const s of defaultServices) {
    await prisma.service.upsert({
      where: { id: s.id },
      update: {},
      create: s,
    });
  }

  await prisma.settings.upsert({
    where: { id: 1 },
    update: {},
    create: { id: 1, platformFeePct: 8, perKm: 120 },
  });

  console.log('seeded services and settings');
}

main()
  .catch((e) => console.error(e))
  .finally(() => prisma.$disconnect());