const MinHeap = require('./heap');
const { haversine } = require('./geo');

/**
 * Best-first search over non-negative edge weights, shared by Dijkstra and A*.
 *
 * Nodes leave the priority queue in order of f = g + h, where g is the best known road distance
 * from the start and h(node) estimates the rest. With h = 0 this is Dijkstra's algorithm. With a
 * consistent h (never more than edge weight + h of the next node) a node's g is final when it is
 * settled, so the search can keep a closed set and stop as soon as the goal is settled.
 * Stale queue entries are skipped on pop (lazy deletion) instead of a decrease-key operation.
 *
 * Time O((V + E) log V), space O(V).
 *
 * With options.trace the result also has `trace`, the order of the search for visualisation:
 *   order[k]     node index settled at step k (steps count from 0)
 *   parents[k]   node index it was reached from (-1 for the start)
 *   discovered   flat [nodeIndex, step, ...]: the node first entered the frontier once `step`
 *                nodes had been settled (the start: step 0)
 */
function bestFirstSearch(graph, start, goal, h, { trace = false } = {}) {
  if (!graph.getNode(start) || !graph.getNode(goal)) {
    throw new Error('Start and goal must be nodes of the graph.');
  }
  const t0 = performance.now();
  const dist = new Map([[start, 0]]);
  const prev = new Map();
  const settled = new Set();
  const pq = new MinHeap(entry => entry.f);
  const record = trace ? { order: [], parents: [], discovered: [graph.getNode(start).index, 0] } : null;
  const indexOf = id => graph.getNode(id).index;

  pq.push({ id: start, f: h(start) });
  while (!pq.isEmpty()) {
    const { id } = pq.pop();
    if (settled.has(id)) continue; // stale entry
    settled.add(id);
    if (record) {
      record.order.push(indexOf(id));
      record.parents.push(prev.has(id) ? indexOf(prev.get(id)) : -1);
    }
    if (id === goal) break;

    const g = dist.get(id);
    for (const { node, weight } of graph.getNeighbors(id)) {
      if (settled.has(node)) continue;
      const candidate = g + weight;
      const known = dist.get(node);
      if (known === undefined || candidate < known) {
        if (record && known === undefined) record.discovered.push(indexOf(node), settled.size);
        dist.set(node, candidate);
        prev.set(node, id);
        pq.push({ id: node, f: candidate + h(node) });
      }
    }
  }
  const timeMs = performance.now() - t0;

  const reached = settled.has(goal);
  const path = [];
  if (reached) {
    for (let node = goal; node !== undefined; node = prev.get(node)) path.push(node);
    path.reverse();
  }
  const result = { path, distance: reached ? dist.get(goal) : null, nodesVisited: settled.size, timeMs };
  if (record) result.trace = record;
  return result;
}

function dijkstra(graph, start, goal, options) {
  return bestFirstSearch(graph, start, goal, () => 0, options);
}

// Straight-line (Haversine) distance to the goal: admissible and consistent when edge weights
// are at least the Haversine length of the edge, which is how the road graphs are built.
function haversineHeuristic(graph, goal) {
  const target = graph.getNode(goal);
  return id => {
    const node = graph.getNode(id);
    return haversine(node.y, node.x, target.y, target.x);
  };
}

// options.heuristic(graph, goal) -> (nodeId -> estimate) replaces the Haversine heuristic,
// e.g. for graphs whose coordinates are not latitude/longitude.
function aStar(graph, start, goal, options = {}) {
  if (!graph.getNode(goal)) throw new Error('Start and goal must be nodes of the graph.');
  const makeHeuristic = options.heuristic || haversineHeuristic;
  return bestFirstSearch(graph, start, goal, makeHeuristic(graph, goal), options);
}

/**
 * Shortest paths from one start node to several targets with a single Dijkstra search, which
 * stops once every target is settled (used for the stop-to-stop distance table: one search per
 * stop instead of one per pair). Returns one { distance, path } per target, in target order;
 * an unreachable target gets distance null and an empty path.
 */
function dijkstraToMany(graph, start, targets) {
  const dist = new Map([[start, 0]]);
  const prev = new Map();
  const settled = new Set();
  const remaining = new Set(targets);
  const pq = new MinHeap(entry => entry.f);
  pq.push({ id: start, f: 0 });

  while (!pq.isEmpty() && remaining.size > 0) {
    const { id } = pq.pop();
    if (settled.has(id)) continue;
    settled.add(id);
    remaining.delete(id);
    const g = dist.get(id);
    for (const { node, weight } of graph.getNeighbors(id)) {
      if (settled.has(node)) continue;
      const candidate = g + weight;
      if (candidate < (dist.get(node) ?? Infinity)) {
        dist.set(node, candidate);
        prev.set(node, id);
        pq.push({ id: node, f: candidate });
      }
    }
  }

  return targets.map(target => {
    if (!settled.has(target)) return { distance: null, path: [] };
    const path = [];
    for (let node = target; node !== undefined; node = prev.get(node)) path.push(node);
    return { distance: dist.get(target), path: path.reverse() };
  });
}

module.exports = { dijkstra, aStar, dijkstraToMany, bestFirstSearch };
