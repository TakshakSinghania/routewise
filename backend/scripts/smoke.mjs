// End-to-end smoke test against a running RouteWise backend (local or deployed). Read-only.
// Usage: node scripts/smoke.mjs [baseUrl]      (default http://localhost:5001)
// Requests are paced to stay well inside the API rate limit.
const base = (process.argv[2] || 'http://localhost:5001').replace(/\/$/, '');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function call(path, body) {
  await sleep(400);
  const res = await fetch(base + path, body === undefined ? {} : {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { status: res.status, json: await res.json().catch(() => null) };
}

let failures = 0;
function check(name, ok, detail = '') {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
}

// Four points inside a routing box: corners pulled 30% toward the centre.
const pointsIn = ([[minLat, minLng], [maxLat, maxLng]]) => [[0.3, 0.3], [0.3, 0.7], [0.7, 0.7], [0.7, 0.3]]
  .map(([a, b]) => ({ lat: minLat + a * (maxLat - minLat), lng: minLng + b * (maxLng - minLng) }));

console.log(`RouteWise smoke test against ${base}\n`);
const health = await call('/health');
check('GET /health', health.status === 200 && health.json?.status === 'ok', `HTTP ${health.status}`);

const { json: { cities = [] } = {} } = await call('/api/cities');
check('GET /api/cities lists cities', cities.length > 0, `${cities.length} cities`);

for (const city of cities) {
  const stops = pointsIn(city.bounds);
  const route = await call('/api/route', { cityId: city.id, stops: stops.slice(0, 2) });
  const leg = route.json?.legs?.[0];
  check(`${city.id}: route`, route.status === 200 && leg && Math.abs(leg.dijkstra.distance - leg.astar.distance) < 1e-6,
    leg ? `${Math.round(leg.distance)} m, Dijkstra ${leg.dijkstra.nodesVisited} vs A* ${leg.astar.nodesVisited} nodes` : `HTTP ${route.status}`);

  const opt = await call('/api/optimize', { cityId: city.id, stops, roundTrip: true });
  const o = opt.json;
  check(`${city.id}: optimize`, opt.status === 200 && o.optimized.distance <= o.nearestNeighbor.distance + 1e-6 && o.optimized.distance >= o.exact.distance - 1e-6,
    o?.optimized ? `given ${Math.round(o.original.distance)} m -> ${Math.round(o.optimized.distance)} m (exact ${Math.round(o.exact.distance)} m)` : `HTTP ${opt.status}`);

  const far = await call('/api/snap', { cityId: city.id, lat: 0, lng: 0 });
  check(`${city.id}: point outside the area is refused`, far.status === 400);
}

const geo = await call(`/api/geocode?cityId=london&q=${encodeURIComponent('covent garden')}`);
check('GET /api/geocode (live provider)', geo.status === 200 ? geo.json.results.length > 0 : geo.status >= 502,
  geo.status === 200 ? `${geo.json.results.length} results` : `provider unavailable: HTTP ${geo.status} ${geo.json?.error}`);

console.log(`\n${failures === 0 ? 'All checks passed.' : `${failures} check(s) failed.`}`);
process.exit(failures === 0 ? 0 : 1);
