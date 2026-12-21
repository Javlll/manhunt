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
  // Javi's zone + jail, set by walking the park with the zone editor (room MMKY, Dec 20 2026, second edit)
  zone: [{ lat: 37.567207, lng: -122.294744 }, { lat: 37.567386, lng: -122.294489 }, { lat: 37.56728, lng: -122.294354 },
         { lat: 37.567482, lng: -122.294101 }, { lat: 37.567716, lng: -122.293662 }, { lat: 37.567851, lng: -122.293124 },
         { lat: 37.567587, lng: -122.292683 }, { lat: 37.567401, lng: -122.292067 }, { lat: 37.566799, lng: -122.292334 },
         { lat: 37.566193, lng: -122.292567 }, { lat: 37.565596, lng: -122.292704 }, { lat: 37.565599, lng: -122.294304 },
         { lat: 37.565602, lng: -122.294959 }, { lat: 37.565933, lng: -122.294978 }, { lat: 37.565925, lng: -122.294254 },
         { lat: 37.566333, lng: -122.294083 }, { lat: 37.566769, lng: -122.294354 }],
  jail: { lat: 37.566677, lng: -122.293632, r: 13 },
  // the play structure (Joinville Park Playground on OpenStreetMap, nudged onto the structure in the satellite photo)
  start: { lat: 37.566099, lng: -122.292884 },
  noGo: [px(300, 1460), px(560, 1460), px(560, 1890), px(300, 1890)], // swim center building
};

// If the host phone saved a newer zone in the editor, every screen on that phone uses it
// (tour, demo, story, new rooms), so all the maps line up.
try {
  const saved = typeof localStorage !== 'undefined' && JSON.parse(localStorage.getItem('mh-zone') || 'null');
  if (saved && saved.zone?.length >= 3 && saved.jail) { JOINVILLE.zone = saved.zone; JOINVILLE.jail = saved.jail; }
  const st = typeof localStorage !== 'undefined' && JSON.parse(localStorage.getItem('mh-start') || 'null');
  if (st && st.lat) JOINVILLE.start = st;
} catch (e) {}

// The no-camping area (the yellow infield Javi marked around the jail), in meters east/north of the jail.
// It moves with the jail if the jail is moved.
const CAMP_SHAPE = [[-5.4, 29], [4.5, 29.4], [13.9, 25.8], [20, 19.5], [25, 13.2], [28, 5.4], [17.9, -4.1], [12.4, -10.4],
  [0, -14.3], [-5.4, -13.5], [-12.8, -5.7], [-19.9, 6.1], [-21.5, 15.6], [-17.6, 22.7], [-11.3, 26.6]];
export function campArea(jail) {
  return CAMP_SHAPE.map(([e, n]) => ({ lat: jail.lat + n / M_PER_LAT, lng: jail.lng + e / M_PER_LNG }));
}
// a seeker counts as "at the jail" inside that area, or inside the jail circle itself
export function inCampArea(p, jail, accuracy = 10) {
  return inPolygon(p, campArea(jail)) || nearJail(p, jail, accuracy);
}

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
