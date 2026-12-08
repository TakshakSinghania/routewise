const express = require('express');
const { dijkstra, aStar } = require('../dsa/shortestPath');
const { planStops } = require('../dsa/tsp');
const { isLatLng, stopsError, roundTripError } = require('../validation');
const { cityGraphs, getCity, citySummary, snapToRoad, cityNetwork } = require('../services/cityGraphs');
const { searchPlaces } = require('../services/geocoder');
const rateLimiter = require('../middleware/rateLimiter');

const router = express.Router();

const MAX_SNAP_DISTANCE_M = 500; // points further than this from any road are outside the routing area
const MAX_ROUTE_STOPS = 10; // each leg runs Dijkstra and A* twice (timed, then traced)
const MAX_OPTIMIZE_STOPS = 25; // one Dijkstra search per stop plus O(n^3) 2-opt passes
const MAX_QUERY_LENGTH = 100;

// Place search goes to a shared public service, so it has its own, stricter allowance:
// bursts of 10, then 2 per second per client (the client also debounces typing).
const geocodeLimiter = rateLimiter(10, 2);

const coords = (graph, id) => {
  const node = graph.getNode(id);
  return [node.y, node.x];
};

function cityFrom(req, res) {
  const city = getCity(req.body.cityId);
  if (!city) res.status(400).json({ error: 'Unknown cityId.' });
  return city;
}

// Snaps every stop to the road network, or answers 400 naming the first stop that is off it.
function snapStops(city, stops, res) {
  const snapped = stops.map(stop => snapToRoad(city, stop));
  const far = snapped.findIndex(s => s.distance > MAX_SNAP_DISTANCE_M);
  if (far !== -1) {
    res.status(400).json({ error: `Stop ${far + 1} is outside the routing area (${city.area || city.name}).`, stop: far });
    return null;
  }
  return snapped;
}

const snappedStop = (graph, s) => {
  const [lat, lng] = coords(graph, s.id);
  return { lat, lng, snapDistance: s.distance };
};

router.get('/cities', (req, res) => {
  res.json({ cities: Object.values(cityGraphs).map(citySummary) });
});

// The road graph itself, for drawing the network and replaying searches. It never changes
// while the server runs, so browsers may cache it.
router.get('/cities/:cityId/network', (req, res) => {
  const city = getCity(req.params.cityId);
  if (!city) return res.status(404).json({ error: 'Unknown city.' });
  res.set('Cache-Control', 'public, max-age=3600').json(cityNetwork(city));
});

router.post('/snap', (req, res) => {
  const city = cityFrom(req, res);
  if (!city) return;
  if (!isLatLng(req.body)) return res.status(400).json({ error: 'Missing or invalid coordinates.' });
  const snapped = snapToRoad(city, req.body);
  if (snapped.distance > MAX_SNAP_DISTANCE_M) {
    return res.status(400).json({ error: `That point is outside the routing area (${city.area || city.name}).` });
  }
  res.json(snappedStop(city.graph, snapped));
});

/**
 * Road route through the stops in the given order (and back to the first with roundTrip).
 * Every leg is solved with both Dijkstra and A*, so the client can compare them and replay
 * either search. Times are measured on a run without tracing; the trace comes from a second run.
 */
router.post('/route', (req, res) => {
  const city = cityFrom(req, res);
  if (!city) return;
  const { stops, roundTrip = false } = req.body;
  const invalid = stopsError(stops, 2, MAX_ROUTE_STOPS) || roundTripError(roundTrip);
  if (invalid) return res.status(400).json({ error: invalid });

  const { graph } = city;
  const snapped = snapStops(city, stops, res);
  if (!snapped) return;

  const pairs = snapped.slice(0, -1).map((s, i) => [i, i + 1]);
  if (roundTrip) pairs.push([snapped.length - 1, 0]);

  const legs = [];
  for (const [from, to] of pairs) {
    const start = snapped[from].id;
    const goal = snapped[to].id;
    const runs = {};
    for (const [name, search] of [['dijkstra', dijkstra], ['astar', aStar]]) {
      const timed = search(graph, start, goal);
      const traced = search(graph, start, goal, { trace: true });
      if (timed.distance === null) {
        return res.status(422).json({ error: `No road route from stop ${from + 1} to stop ${to + 1}.` });
      }
      runs[name] = {
        distance: timed.distance,
        nodesVisited: timed.nodesVisited,
        timeMs: timed.timeMs,
        path: timed.path.map(id => coords(graph, id)),
        trace: traced.trace,
      };
    }
    // Both are exact algorithms: a disagreement would be a bug, never something to show.
    if (Math.abs(runs.dijkstra.distance - runs.astar.distance) > 1e-6) {
      throw new Error(`Dijkstra and A* disagree on leg ${from}->${to}.`);
    }
    legs.push({ from, to, distance: runs.dijkstra.distance, dijkstra: runs.dijkstra, astar: runs.astar });
  }

  res.json({
    cityId: city.id,
    roundTrip,
    stops: snapped.map(s => snappedStop(graph, s)),
    distance: legs.reduce((sum, leg) => sum + leg.distance, 0),
    legs,
  });
});

/**
 * Best visiting order for the stops. The first stop is the start; without roundTrip the last
 * stop is the fixed destination. Reports the given order, Nearest Neighbor, the 2-opt result
 * and, for up to 8 movable stops, the exact optimum, all measured on the same road distances.
 */
router.post('/optimize', (req, res) => {
  const city = cityFrom(req, res);
  if (!city) return;
  const { stops, roundTrip = false } = req.body;
  const invalid = stopsError(stops, 3, MAX_OPTIMIZE_STOPS) || roundTripError(roundTrip);
  if (invalid) return res.status(400).json({ error: invalid });
  if (!roundTrip && stops.length < 4) {
    return res.status(400).json({ error: 'With a fixed destination, at least two stops between start and destination are needed to reorder.' });
  }

  const { graph } = city;
  const t0 = performance.now();
  const snapped = snapStops(city, stops, res);
  if (!snapped) return;
  const plan = planStops(graph, snapped.map(s => s.id), { closed: roundTrip });
  if (plan.error) return res.status(422).json({ error: plan.error });

  res.json({
    cityId: city.id,
    roundTrip,
    stops: snapped.map(s => snappedStop(graph, s)),
    matrixMs: plan.matrixMs,
    original: plan.original,
    nearestNeighbor: plan.nearestNeighbor,
    optimized: plan.optimized,
    exact: plan.exact,
    legs: plan.legs.map(({ from, to, distance }) => ({ from, to, distance })),
    path: plan.path.map(id => coords(graph, id)),
    totalMs: performance.now() - t0,
  });
});

// Validation runs before the search allowance, so rejected requests do not use it up.
router.get('/geocode', (req, res, next) => {
  req.city = getCity(req.query.cityId);
  if (!req.city) return res.status(400).json({ error: 'Unknown cityId.' });
  req.q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  if (req.q.length < 2 || req.q.length > MAX_QUERY_LENGTH) {
    return res.status(400).json({ error: `Search text must be 2 to ${MAX_QUERY_LENGTH} characters.` });
  }
  next();
}, geocodeLimiter, async (req, res, next) => {
  try {
    res.json({ results: await searchPlaces(req.city, req.q) });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
