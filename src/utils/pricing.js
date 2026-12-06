const SIZE_FACTOR = { 'Single Room': 0.6, '1 Bedroom': 0.8, '2 Bedrooms': 1, '3 Bedrooms': 1.3, 'Full House': 1.7, Custom: 1.2 };
const SIZE_WORKERS = { 'Single Room': 2, '1 Bedroom': 2, '2 Bedrooms': 3, '3 Bedrooms': 4, 'Full House': 5, Custom: 3 };
const VEHICLES = [
  { id: 'suzuki', name: 'Suzuki Pickup', maxUnits: 12, factor: 1 },
  { id: 'mazda', name: 'Mazda', maxUnits: 24, factor: 1.4 },
  { id: 'shehzore', name: 'Shehzore', maxUnits: 40, factor: 1.9 },
  { id: 'truck', name: 'Truck', maxUnits: 999, factor: 2.5 },
];

function calculateEstimate({ houseSize, services = [], distanceKm = 0, vehicle }, catalog, settings) {
  const f = SIZE_FACTOR[houseSize] ?? 1;
  const lines = [];

  services.forEach((id) => {
    const s = catalog.find((x) => x.id === id);
    if (!s) return;

    if (id === 'transport') {
      const v = VEHICLES.find((x) => x.id === vehicle) || VEHICLES[0];
      lines.push({
        label: `Transport (${v.name}, ${distanceKm || 0} km)`,
        amount: Math.round((s.price + settings.perKm * (distanceKm || 0)) * v.factor),
      });
    } else if (id === 'labour') {
      const w = SIZE_WORKERS[houseSize] ?? 3;
      lines.push({ label: `Labour (${w} workers)`, amount: s.price * w });
    } else {
      lines.push({ label: s.name, amount: Math.round(s.price * f) });
    }
  });

  const subtotal = lines.reduce((a, l) => a + l.amount, 0);
  const fee = Math.round((subtotal * settings.platformFeePct) / 100);

  return { lines, subtotal, fee, total: subtotal + fee };
}

module.exports = { calculateEstimate, SIZE_WORKERS, VEHICLES };