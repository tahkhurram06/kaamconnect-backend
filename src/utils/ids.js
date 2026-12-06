const prisma = require('../config/prisma');

// finds the next booking number by counting existing bookings
// starts at 1001 to match the frontend's expectation
async function nextBookingId() {
  const count = await prisma.booking.count();
  return `KC-${1001 + count}`;
}

function pad(n) {
  return n < 10 ? `0${n}` : `${n}`;
}

// one QR-tagged item per unit in the inventory, capped at 60 like the frontend does
function expandItems(bookingId, inventory) {
  const items = [];
  let n = 1;
  for (const line of inventory) {
    for (let i = 0; i < line.qty; i++) {
      items.push({
        id: `${bookingId}-${pad(n++)}`,
        bookingId,
        name: line.name,
        category: line.category,
        fragile: !!line.fragile,
      });
    }
  }
  return items.slice(0, 60);
}

module.exports = { nextBookingId, expandItems };