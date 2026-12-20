// Map math for Joinville Park. Coordinates are a first estimate from Javi's map
// screenshot, anchored on the swim center (37.56587, -122.29387). Fix on the Tuesday test.

const M_PER_LAT = 111320;
const M_PER_LNG = 111320 * Math.cos((37.566 * Math.PI) / 180);

export function distM(a, b) {
  const dy = (a.lat - b.lat) * M_PER_LAT;
  const dx = (a.lng - b.lng) * M_PER_LNG;
  return Math.hypot(dx, dy);
}

export function bearingDeg(from, to) {
  const dy = (to.lat - from.lat) * M_PER_LAT;
  const dx = (to.lng - from.lng) * M_PER_LNG;
  return ((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360;
}

// screenshot pixels -> lat/lng (0.2 m per pixel, swim center at pixel 425,1680)
const POOL = { lat: 37.56587, lng: -122.29387 };
function px(x, y) {
  return { lat: POOL.lat + ((1680 - y) * 0.2) / M_PER_LAT, lng: POOL.lng + ((x - 425) * 0.2) / M_PER_LNG };
}

export const JOINVILLE = {
  name: 'Joinville Park',
  // follows the yellow outline; stops at the path on the water side and before the east backyards
  zone: [px(60, 1000), px(230, 760), px(560, 700), px(840, 770), px(1090, 890), px(1050, 1150),
         px(1000, 1500), px(950, 1880), px(230, 1900), px(200, 1450), px(120, 1200)],
  jail: px(640, 1280),
  noGo: [px(300, 1460), px(560, 1460), px(560, 1890), px(300, 1890)], // swim center building
};

export function inPolygon(p, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.lat > p.lat) !== (b.lat > p.lat) &&
        p.lng < ((b.lng - a.lng) * (p.lat - a.lat)) / (b.lat - a.lat) + a.lng) inside = !inside;
  }
  return inside;
}

function distToSegM(p, a, b) {
  const P = { x: p.lng * M_PER_LNG, y: p.lat * M_PER_LAT };
  const A = { x: a.lng * M_PER_LNG, y: a.lat * M_PER_LAT };
  const B = { x: b.lng * M_PER_LNG, y: b.lat * M_PER_LAT };
  const dx = B.x - A.x, dy = B.y - A.y;
  const t = Math.max(0, Math.min(1, ((P.x - A.x) * dx + (P.y - A.y) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(P.x - (A.x + t * dx), P.y - (A.y + t * dy));
}

export function distToEdgeM(p, poly) {
  let best = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) best = Math.min(best, distToSegM(p, poly[i], poly[j]));
  return best;
}

// Out of zone only when clearly outside: past the edge by more than GPS slop.
export function zoneStatus(p, poly, accuracy = 10) {
  if (inPolygon(p, poly)) return 'in';
  const slop = Math.max(10, Math.min(accuracy || 10, 30));
  return distToEdgeM(p, poly) > slop ? 'out' : 'edge';
}

export const JAIL_RADIUS_M = 20;
export function nearJail(p, jail, accuracy = 10) {
  return distM(p, jail) <= ((jail && jail.r) || JAIL_RADIUS_M) + Math.min(accuracy || 0, 15);
}

export function centroid(poly) {
  const s = poly.reduce((a, p) => ({ lat: a.lat + p.lat, lng: a.lng + p.lng }), { lat: 0, lng: 0 });
  return { lat: s.lat / poly.length, lng: s.lng / poly.length };
}
