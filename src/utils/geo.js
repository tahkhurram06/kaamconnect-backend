// straight-line (great-circle) distance between two lat/lng points, in km.
// Used server-side to sanity-check a claimed road distance: actual road
// distance is never shorter than this, so it catches a lowballed distanceKm
// without needing a geocoding API call on every booking.
function haversineKm(a, b) {
  const R = 6371;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

module.exports = { haversineKm };
