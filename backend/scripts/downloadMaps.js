/**
 * Rebuilds data/map_<city>.json from OpenStreetMap via the Overpass API.
 * Usage: npm run download-maps [-- cityId ...]   (default: every city below)
 *
 * Only roads a car may use are kept, and one-way rules follow OSM tagging:
 *   oneway=yes|true|1 -> forward only; oneway=-1|reverse -> backward only;
 *   junction=roundabout|circular and highway=motorway(_link) are one-way unless oneway=no.
 * Edge weights are the Haversine length of each segment in metres (the A* heuristic relies on it).
 * Be gentle with the shared Overpass servers: one city at a time, with a pause in between.
 */
const fs = require('fs');
const path = require('path');
const { haversine } = require('../dsa/geo');

const OVERPASS_URL = process.env.OVERPASS_URL || 'https://overpass-api.de/api/interpreter';
const CITIES = {
  new_york: { name: 'New York', bbox: [40.705, -74.015, 40.725, -73.995] },
  london: { name: 'London', bbox: [51.495, -0.13, 51.515, -0.11] },
  paris: { name: 'Paris', bbox: [48.846, 2.342, 48.866, 2.362] },
  tokyo: { name: 'Tokyo', bbox: [35.65, 139.69, 35.67, 139.71] },
  seoul: { name: 'Seoul', bbox: [37.556, 126.968, 37.576, 126.988] },
};
const DRIVABLE = 'motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|service|motorway_link|trunk_link|primary_link|secondary_link|tertiary_link|road';

// Travel direction for cars along the way's node order: 1 forward only, -1 backward only, 0 both,
// null = skip the way (direction changes with time, e.g. oneway=reversible, which a static graph
// cannot represent honestly). Vehicle-specific tags override the general one.
function direction(tags) {
  const oneway = tags['oneway:motor_vehicle'] ?? tags['oneway:vehicle'] ?? tags.oneway;
  if (oneway === 'reversible' || oneway === 'alternating') return null;
  if (oneway === '-1' || oneway === 'reverse') return -1;
  if (oneway === 'yes' || oneway === 'true' || oneway === '1') return 1;
  if (oneway === 'no' || oneway === 'false' || oneway === '0') return 0;
  if (tags.junction === 'roundabout' || tags.junction === 'circular') return 1;
  if (tags.highway === 'motorway' || tags.highway === 'motorway_link') return 1;
  return 0;
}

function buildGraph(elements) {
  const coords = new Map();
  for (const el of elements) if (el.type === 'node') coords.set(el.id, el);
  const edges = [];
  for (const way of elements) {
    if (way.type !== 'way' || !way.nodes) continue;
    const dir = direction(way.tags || {});
    if (dir === null) continue;
    for (let i = 0; i + 1 < way.nodes.length; i++) {
      let [a, b] = [coords.get(way.nodes[i]), coords.get(way.nodes[i + 1])];
      if (!a || !b || a.id === b.id) continue;
      if (dir === -1) [a, b] = [b, a];
      edges.push({ source: String(a.id), target: String(b.id), weight: haversine(a.lat, a.lon, b.lat, b.lon), isOneWay: dir !== 0 });
    }
  }
  const used = new Set(edges.flatMap(e => [e.source, e.target]));
  const nodes = [...coords.values()].filter(n => used.has(String(n.id))).map(n => ({ id: String(n.id), lat: n.lat, lng: n.lon }));
  return { nodes, edges };
}

const DATA_DIR = path.join(__dirname, '..', 'data');

// fetchImpl and dataDir are injectable for tests.
async function download(id, { fetchImpl = fetch, dataDir = DATA_DIR } = {}) {
  const { name, bbox } = CITIES[id];
  const query = `[out:json][timeout:90];way["highway"~"^(${DRIVABLE})$"]["access"!~"^(no|private)$"]["motor_vehicle"!~"^(no|private)$"]["area"!="yes"](${bbox.join(',')});(._;>;);out body;`;
  const response = await fetchImpl(OVERPASS_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'RouteWise-map-importer' },
    body: `data=${encodeURIComponent(query)}`,
    signal: AbortSignal.timeout(120000),
  });
  if (!response.ok) throw new Error(`Overpass returned HTTP ${response.status}`);
  let data;
  try {
    data = JSON.parse(await response.text());
  } catch {
    throw new Error('Overpass sent a non-JSON reply (the server is usually busy); try again later or set OVERPASS_URL to another instance');
  }
  // A query that hits Overpass's own limits still returns 200, with partial data and a remark: never save that.
  if (/error/i.test(data.remark || '')) throw new Error(`Overpass reported: ${data.remark}`);
  if (!Array.isArray(data.elements)) throw new Error('Overpass reply has no elements');
  const graph = buildGraph(data.elements);
  if (graph.nodes.length === 0) throw new Error(`Overpass returned no roads for ${name}; keeping the existing data`);
  const [minLat, minLng, maxLat, maxLng] = bbox;
  const file = path.join(dataDir, `map_${id}.json`);
  // Write beside the target and rename, so an interrupted write never leaves a half-written city file.
  fs.writeFileSync(`${file}.tmp`, JSON.stringify({ name, bounds: [[minLat, minLng], [maxLat, maxLng]], center: [(minLat + maxLat) / 2, (minLng + maxLng) / 2], ...graph }));
  fs.renameSync(`${file}.tmp`, file);
  console.log(`${name}: ${graph.nodes.length} nodes, ${graph.edges.length} road segments -> ${path.relative(process.cwd(), file)}`);
}

async function main() {
  const ids = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(CITIES);
  for (const [i, id] of ids.entries()) {
    if (!CITIES[id]) throw new Error(`Unknown city "${id}". Known: ${Object.keys(CITIES).join(', ')}`);
    if (i > 0) await new Promise(resolve => setTimeout(resolve, 5000));
    await download(id);
  }
}

if (require.main === module) {
  main().catch(error => {
    console.error(`Map download failed: ${error.message}`);
    process.exit(1);
  });
}

module.exports = { buildGraph, direction, download };
