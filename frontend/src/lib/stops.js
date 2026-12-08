// The stop list: an ordered list of slots. A slot is empty (lat null) until a place or a map
// point fills it. The first slot is the start; without a round trip the last is the destination.

export const MAX_STOPS = 10;
let nextKey = 1;

export const emptyStop = () => ({ key: nextKey++, label: '', detail: null, lat: null, lng: null });
export const makeStop = ({ label, detail = null, lat, lng }) => ({ key: nextKey++, label, detail, lat, lng });
export const isFilled = (stop) => stop.lat !== null && stop.lng !== null;
export const initialStops = () => [emptyStop(), emptyStop()];

// Puts a new point in the first empty slot; otherwise adds it as the last stop before the
// destination (or at the end of a round trip). Returns null when the list is full.
export function addPoint(stops, point, roundTrip) {
  const empty = stops.findIndex((s) => !isFilled(s));
  if (empty !== -1) return stops.map((s, i) => (i === empty ? { ...point, key: s.key } : s));
  if (stops.length >= MAX_STOPS) return null;
  const at = roundTrip ? stops.length : stops.length - 1;
  return [...stops.slice(0, at), point, ...stops.slice(at)];
}

export function replaceStop(stops, index, point) {
  return stops.map((s, i) => (i === index ? { ...point, key: s.key } : s));
}

export function clearStop(stops, index) {
  return stops.map((s, i) => (i === index ? { ...emptyStop(), key: s.key } : s));
}

// Removes a slot, keeping at least two.
export function removeStop(stops, index) {
  const next = stops.filter((_, i) => i !== index);
  while (next.length < 2) next.push(emptyStop());
  return next;
}

export function moveStop(stops, index, delta) {
  const to = index + delta;
  if (to < 0 || to >= stops.length) return stops;
  const next = [...stops];
  [next[index], next[to]] = [next[to], next[index]];
  return next;
}

export function insertEmpty(stops, roundTrip) {
  if (stops.length >= MAX_STOPS) return stops;
  const at = roundTrip ? stops.length : stops.length - 1;
  return [...stops.slice(0, at), emptyStop(), ...stops.slice(at)];
}

export const swapEnds = (stops) => moveStop(stops, 0, stops.length - 1);

// Reorders filled stops by `order` (indexes into the filled stops), keeping empty slots last.
export function applyOrder(stops, order) {
  const filled = stops.filter(isFilled);
  return [...order.map((i) => filled[i]), ...stops.filter((s) => !isFilled(s))];
}

// --- Shareable links: ?city=new_york&rt=1&alg=astar&s=lat,lng,label;lat,lng,label ---------

const round = (x) => Math.round(x * 1e5) / 1e5; // ~1 m

export function encodeState({ cityId, stops, roundTrip, algorithm }) {
  const params = new URLSearchParams({ city: cityId });
  const filled = stops.filter(isFilled);
  if (filled.length) params.set('s', filled.map((s) => [round(s.lat), round(s.lng), s.label.replace(/[;]/g, ' ')].join(',')).join(';'));
  if (roundTrip) params.set('rt', '1');
  if (algorithm !== 'dijkstra') params.set('alg', algorithm);
  return `?${params}`;
}

// Anything malformed is dropped rather than trusted: coordinates must be finite and in range.
export function decodeState(search) {
  const params = new URLSearchParams(search);
  const stops = (params.get('s') || '').split(';').filter(Boolean).slice(0, MAX_STOPS).map((part) => {
    const [lat, lng, ...label] = part.split(',');
    const point = { lat: Number(lat), lng: Number(lng) };
    const valid = lat && lng && Number.isFinite(point.lat) && Number.isFinite(point.lng) && Math.abs(point.lat) <= 90 && Math.abs(point.lng) <= 180;
    return valid ? makeStop({ ...point, label: label.join(',').trim().slice(0, 120) || 'Dropped pin' }) : null;
  }).filter(Boolean);
  while (stops.length < 2) stops.push(emptyStop());
  return {
    cityId: params.get('city'),
    stops,
    roundTrip: params.get('rt') === '1',
    algorithm: params.get('alg') === 'astar' ? 'astar' : 'dijkstra',
  };
}

// A shared link may carry stops from another area or a hand-edited URL: keep only those inside
// bounds ([[minLat, minLng], [maxLat, maxLng]]), padding back to a start and destination.
export function keepInside(stops, [[minLat, minLng], [maxLat, maxLng]]) {
  const outside = (s) => isFilled(s) && !(s.lat >= minLat && s.lat <= maxLat && s.lng >= minLng && s.lng <= maxLng);
  const kept = stops.filter((s) => !outside(s));
  while (kept.length < 2) kept.push(emptyStop());
  return { stops: kept, dropped: stops.filter(outside).length };
}
