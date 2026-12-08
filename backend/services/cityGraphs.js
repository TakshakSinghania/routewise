const fs = require('fs');
const path = require('path');
const Graph = require('../dsa/graph');
const { haversine } = require('../dsa/geo');

const DEFAULT_CITY_ID = 'new_york';
const DATA_DIR = path.join(__dirname, '..', 'data');

// Which part of each city the bundled road graph covers (the files only hold a bounding box).
const AREAS = {
  new_york: 'Lower Manhattan',
  london: 'Covent Garden & South Bank',
  paris: 'Île de la Cité & Le Marais',
  tokyo: 'Shibuya',
  seoul: 'Jung-gu & Jongno',
};

function loadCity(file) {
  const data = JSON.parse(fs.readFileSync(path.join(DATA_DIR, file), 'utf8'));
  const graph = new Graph();
  for (const node of data.nodes) graph.addNode(node.id, node.lng, node.lat);
  for (const edge of data.edges) graph.addEdge(edge.source, edge.target, edge.weight, edge.isOneWay);

  // Stops snap only to the main road network: nodes that can reach, and be reached from, every
  // other one. One-way stubs outside it (mostly roads cut off at the map edge) stay in the graph
  // for routing and display, but a stop there could make a leg impossible.
  const main = graph.largestStronglyConnectedComponent();
  return {
    graph,
    routableNodes: graph.getAllNodes().filter(node => main.has(node.id)),
    name: data.name,
    bounds: data.bounds,
    center: data.center,
  };
}

const cityGraphs = {};
for (const file of fs.readdirSync(DATA_DIR).filter(f => /^map_[a-z_]+\.json$/.test(f)).sort()) {
  const id = file.slice(4, -5);
  cityGraphs[id] = { id, area: AREAS[id] || null, ...loadCity(file) };
}
if (Object.keys(cityGraphs).length === 0) {
  throw new Error(`No road graphs found in ${DATA_DIR}. Run "npm run download-maps".`);
}

// The city a request asked for (no cityId means the default); undefined for unknown ids.
// Own-property check so ids like "constructor" don't resolve to Object.prototype members.
function getCity(cityId = DEFAULT_CITY_ID) {
  return typeof cityId === 'string' && Object.hasOwn(cityGraphs, cityId) ? cityGraphs[cityId] : undefined;
}

function edgeCount(graph) {
  let count = 0;
  for (const edges of graph.adjacencyList.values()) count += edges.length;
  return count;
}

function citySummary(city) {
  return {
    id: city.id,
    name: city.name,
    area: city.area,
    bounds: city.bounds,
    center: city.center,
    nodes: city.graph.size,
    edges: edgeCount(city.graph),
  };
}

// Closest node of the main road network to a point: { id, distance } in metres.
// shortcut: linear scan, ~0.3 ms for these 4-6k node graphs; use a grid index for much larger ones.
function snapToRoad(city, { lat, lng }) {
  let best = null;
  let bestDistance = Infinity;
  for (const node of city.routableNodes) {
    const d = haversine(lat, lng, node.y, node.x);
    if (d < bestDistance) {
      bestDistance = d;
      best = node.id;
    }
  }
  return { id: best, distance: bestDistance };
}

const round6 = (x) => Math.round(x * 1e6) / 1e6;

// The road graph in compact form for drawing: nodes as flat [lat, lng, ...] in node-index order
// (search traces refer to these indexes) and each road segment once as [a, b, oneway(0/1), ...].
// A two-way road (edges both ways) is one segment with oneway 0. Built once per city.
const networkCache = new Map();
function cityNetwork(city) {
  if (networkCache.has(city.id)) return networkCache.get(city.id);
  const { graph } = city;
  const nodes = [];
  for (const id of graph.ids) {
    const node = graph.getNode(id);
    nodes.push(round6(node.y), round6(node.x));
  }
  const directed = new Set();
  for (const [from, edges] of graph.adjacencyList) {
    for (const { node } of edges) directed.add(`${graph.getNode(from).index}>${graph.getNode(node).index}`);
  }
  const segments = [];
  const done = new Set();
  for (const key of directed) {
    if (done.has(key)) continue;
    const [a, b] = key.split('>');
    const reverse = `${b}>${a}`;
    const twoWay = directed.has(reverse);
    done.add(key);
    if (twoWay) done.add(reverse);
    segments.push(Number(a), Number(b), twoWay ? 0 : 1);
  }
  const network = { cityId: city.id, nodes, segments };
  networkCache.set(city.id, network);
  return network;
}

module.exports = { cityGraphs, getCity, citySummary, snapToRoad, cityNetwork, DEFAULT_CITY_ID };
