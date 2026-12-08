/**
 * Visiting-order optimisation for several stops (a travelling-salesperson variant).
 *
 * Stops are numbered 0..n-1 and `d[i][j]` is the road distance from stop i to stop j. Roads can
 * be one-way, so d need not be symmetric. Stop 0 is always the start. Two shapes are supported:
 *   closed (round trip): visit every stop and return to stop 0;
 *   open:                stop n-1 is the fixed destination, the stops in between may be reordered.
 *
 * Nearest Neighbor and 2-opt are heuristics: fast, usually good, not guaranteed optimal.
 * exactOrder checks every order and is only usable for a handful of stops.
 */
const { dijkstraToMany } = require('./shortestPath');

// Total distance of visiting stops in `order`; closed adds the leg back to order[0].
function routeCost(order, d, closed) {
  let total = 0;
  for (let k = 0; k + 1 < order.length; k++) total += d[order[k]][order[k + 1]];
  if (closed && order.length > 1) total += d[order[order.length - 1]][order[0]];
  return total;
}

// Greedy construction: from the start, always drive to the closest stop not visited yet.
// O(n^2). Ties go to the lower stop number, so the result is deterministic.
function nearestNeighbor(d, closed) {
  const n = d.length;
  if (n <= 2) return [...Array(n).keys()];
  const last = closed ? n : n - 1; // stops 1..last-1 are free to reorder
  const unvisited = new Set();
  for (let i = 1; i < last; i++) unvisited.add(i);
  const order = [0];
  let current = 0;
  while (unvisited.size > 0) {
    let best = -1;
    for (const stop of unvisited) {
      if (best === -1 || d[current][stop] < d[current][best]) best = stop;
    }
    order.push(best);
    unvisited.delete(best);
    current = best;
  }
  if (!closed) order.push(n - 1);
  return order;
}

/**
 * 2-opt local search: reverse a section of the route whenever that makes the whole route
 * shorter, until no reversal helps. The whole route is re-measured for every candidate
 * (not just the two changed joins) because reversing a section on one-way roads also changes
 * the cost of every leg inside it. The start (and, for open routes, the destination) never move.
 *
 * Each pass is O(n^3); every accepted move strictly shortens the route, so it terminates;
 * maxMoves is a further safety bound. Returns { order, distance, steps, moves } where steps are
 * the routes after each accepted move (the first entry is the input), capped at maxSteps.
 */
function twoOpt(initial, d, closed, { maxMoves = 10000, maxSteps = 200 } = {}) {
  let order = [...initial];
  let distance = routeCost(order, d, closed);
  const steps = [{ order: [...order], distance }];
  const lo = 1;
  const hi = closed ? order.length - 1 : order.length - 2; // last movable position
  let moves = 0;
  let improved = true;
  while (improved && moves < maxMoves) {
    improved = false;
    for (let i = lo; i < hi && !improved; i++) {
      for (let k = i + 1; k <= hi; k++) {
        const candidate = [...order.slice(0, i), ...order.slice(i, k + 1).reverse(), ...order.slice(k + 1)];
        const cost = routeCost(candidate, d, closed);
        if (cost < distance - 1e-9) {
          order = candidate;
          distance = cost;
          moves++;
          if (steps.length < maxSteps) steps.push({ order: [...order], distance });
          improved = true;
          break; // first improvement: restart the scan on the new route
        }
      }
    }
  }
  return { order, distance, steps, moves };
}

// Optimal order by trying every order of the free stops (branch and bound: a partial route
// that already costs more than the best complete one is abandoned). O((n-1)!) in the worst case.
function exactOrder(d, closed) {
  const n = d.length;
  const free = [];
  for (let i = 1; i < (closed ? n : n - 1); i++) free.push(i);
  const end = closed ? 0 : n - 1;
  let best = null;
  let bestCost = Infinity;
  const order = [0];
  const used = new Array(n).fill(false);

  (function extend(cost) {
    if (cost >= bestCost) return;
    if (order.length === free.length + 1) {
      const total = n === 1 ? 0 : cost + d[order[order.length - 1]][end];
      if (total < bestCost) {
        bestCost = total;
        best = closed ? [...order] : [...order, end];
      }
      return;
    }
    const last = order[order.length - 1];
    for (const stop of free) {
      if (used[stop]) continue;
      used[stop] = true;
      order.push(stop);
      extend(cost + d[last][stop]);
      order.pop();
      used[stop] = false;
    }
  })(0);

  return { order: best, distance: bestCost };
}

const timed = (fn) => {
  const t0 = performance.now();
  const value = fn();
  return { value, timeMs: performance.now() - t0 };
};

/**
 * Plans the visiting order of road-graph stops. One Dijkstra search per stop builds the
 * stop-to-stop road distance table, then Nearest Neighbor builds a route and 2-opt improves it.
 * For few enough free stops the exact optimum is computed too, so the heuristic can be judged.
 *
 * Returns { error } if some stop cannot reach another by road. Otherwise
 * { matrixMs, original, nearestNeighbor, optimized, exact, legs, path } where each route is
 * { order, distance } (timeMs on the computed ones), legs are the road legs of the optimised
 * route and path is its full road path as node ids.
 */
function planStops(graph, stopIds, { closed = false, exactLimit = 8 } = {}) {
  const n = stopIds.length;
  const table = timed(() => stopIds.map(from => dijkstraToMany(graph, from, stopIds)));
  const legsTable = table.value;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      if (legsTable[i][j].distance === null) {
        return { error: `Stop ${j + 1} cannot be reached from stop ${i + 1} by road.` };
      }
    }
  }
  const d = legsTable.map(row => row.map(leg => leg.distance));

  const identity = [...Array(n).keys()];
  const original = { order: identity, distance: routeCost(identity, d, closed) };
  const nn = timed(() => nearestNeighbor(d, closed));
  const opt = timed(() => twoOpt(nn.value, d, closed));
  const freeStops = closed ? n - 1 : n - 2;
  const exact = freeStops <= exactLimit ? timed(() => exactOrder(d, closed)) : null;

  const order = opt.value.order;
  const pairs = order.slice(0, closed ? n : n - 1).map((from, k) => [from, order[(k + 1) % n]]);
  const legs = pairs.map(([from, to]) => ({ from, to, ...legsTable[from][to] }));
  const path = legs.flatMap((leg, k) => (k === legs.length - 1 ? leg.path : leg.path.slice(0, -1)));

  return {
    matrixMs: table.timeMs,
    original,
    nearestNeighbor: { order: nn.value, distance: routeCost(nn.value, d, closed), timeMs: nn.timeMs },
    optimized: { order, distance: opt.value.distance, timeMs: opt.timeMs, moves: opt.value.moves, steps: opt.value.steps },
    exact: exact && { ...exact.value, timeMs: exact.timeMs },
    legs,
    path,
  };
}

module.exports = { routeCost, nearestNeighbor, twoOpt, exactOrder, planStops };
