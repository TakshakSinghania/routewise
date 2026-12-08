const { aStar } = require('../dsa/shortestPath');
const { haversine } = require('../dsa/geo');
const { routeCost, nearestNeighbor, twoOpt, exactOrder, planStops } = require('../dsa/tsp');
const { cityGraphs } = require('../services/cityGraphs');

function rng(seed) {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

// Asymmetric distances (one-way roads make d[i][j] != d[j][i]).
function randomMatrix(n, rand) {
  return Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 0 : 1 + Math.floor(rand() * 100))));
}

// Independent reference: every order of the free stops, no pruning.
function bruteForce(d, closed) {
  const n = d.length;
  const free = [...Array(n).keys()].slice(1, closed ? n : n - 1);
  let best = Infinity;
  const permute = (rest, prefix) => {
    if (rest.length === 0) {
      const order = closed ? [0, ...prefix] : [0, ...prefix, n - 1];
      best = Math.min(best, routeCost(order, d, closed));
      return;
    }
    rest.forEach((stop, i) => permute([...rest.slice(0, i), ...rest.slice(i + 1)], [...prefix, stop]));
  };
  permute(free, []);
  return best;
}

const isPermutation = (order, n) => [...order].sort((a, b) => a - b).every((v, i) => v === i) && order.length === n;

describe('routeCost', () => {
  const d = [[0, 1, 9], [2, 0, 3], [4, 5, 0]];
  test('open route sums the legs', () => expect(routeCost([0, 1, 2], d, false)).toBe(4));
  test('closed route adds the leg back to the start', () => expect(routeCost([0, 1, 2], d, true)).toBe(8));
  test('direction matters on one-way distances', () => expect(routeCost([0, 2, 1], d, true)).toBe(16));
});

describe('nearestNeighbor', () => {
  test('always drives to the closest unvisited stop', () => {
    const d = [[0, 5, 1, 9], [5, 0, 2, 1], [1, 2, 0, 7], [9, 1, 7, 0]];
    expect(nearestNeighbor(d, true)).toEqual([0, 2, 1, 3]);
  });

  test('open routes keep the destination last even when it is the closest stop', () => {
    const d = [[0, 9, 9, 1], [9, 0, 1, 1], [9, 1, 0, 1], [1, 1, 1, 0]];
    const order = nearestNeighbor(d, false);
    expect(order[0]).toBe(0);
    expect(order.at(-1)).toBe(3);
    expect(isPermutation(order, 4)).toBe(true);
  });
});

describe('twoOpt', () => {
  test('a 3-stop round trip on one-way roads is turned around when the other direction is shorter', () => {
    // 0 -> 1 -> 2 -> 0 costs 30; 0 -> 2 -> 1 -> 0 costs 3.
    const d = [[0, 10, 1], [1, 0, 10], [10, 1, 0]];
    const { order, distance } = twoOpt([0, 1, 2], d, true);
    expect(order).toEqual([0, 2, 1]);
    expect(distance).toBe(3);
  });

  test.each([true, false])('closed=%p: never worse than its input, endpoints fixed, a local optimum', (closed) => {
    const rand = rng(7);
    for (let trial = 0; trial < 60; trial++) {
      const n = 4 + Math.floor(rand() * 9);
      const d = randomMatrix(n, rand);
      const start = nearestNeighbor(d, closed);
      const result = twoOpt(start, d, closed);
      expect(isPermutation(result.order, n)).toBe(true);
      expect(result.order[0]).toBe(0);
      if (!closed) expect(result.order.at(-1)).toBe(n - 1);
      expect(result.distance).toBeCloseTo(routeCost(result.order, d, closed), 9);
      expect(result.distance).toBeLessThanOrEqual(routeCost(start, d, closed));
      expect(result.steps[0].order).toEqual(start);
      expect(result.steps.at(-1).distance).toBe(result.distance);
      for (let k = 1; k < result.steps.length; k++) expect(result.steps[k].distance).toBeLessThan(result.steps[k - 1].distance);

      // No single section reversal improves the result any more.
      const hi = closed ? n - 1 : n - 2;
      for (let i = 1; i < hi; i++) {
        for (let k = i + 1; k <= hi; k++) {
          const o = result.order;
          const candidate = [...o.slice(0, i), ...o.slice(i, k + 1).reverse(), ...o.slice(k + 1)];
          expect(routeCost(candidate, d, closed)).toBeGreaterThanOrEqual(result.distance - 1e-9);
        }
      }
    }
  });
});

describe('exactOrder', () => {
  test.each([true, false])('closed=%p: matches an unpruned brute force and is never beaten by 2-opt', (closed) => {
    const rand = rng(99);
    for (let trial = 0; trial < 40; trial++) {
      const n = 3 + Math.floor(rand() * 6);
      const d = randomMatrix(n, rand);
      const exact = exactOrder(d, closed);
      expect(exact.distance).toBe(bruteForce(d, closed));
      expect(routeCost(exact.order, d, closed)).toBe(exact.distance);
      expect(exact.order[0]).toBe(0);
      if (!closed) expect(exact.order.at(-1)).toBe(n - 1);
      expect(twoOpt(nearestNeighbor(d, closed), d, closed).distance).toBeGreaterThanOrEqual(exact.distance);
    }
  });
});

// Every edge weight is at least the straight-line length of the edge: this is what makes the
// Haversine A* heuristic admissible on the bundled data.
describe.each(Object.keys(cityGraphs).sort())('%s road data', (cityId) => {
  const { graph, routableNodes } = cityGraphs[cityId];

  test('edge weights are never shorter than the straight line between their ends', () => {
    for (const [from, edges] of graph.adjacencyList) {
      const a = graph.getNode(from);
      for (const { node, weight } of edges) {
        const b = graph.getNode(node);
        expect(weight).toBeGreaterThanOrEqual(haversine(a.y, a.x, b.y, b.x) - 1e-6);
      }
    }
  });

  test('stop plans: valid permutations over real road legs, honest totals', () => {
    const rand = rng(cityId.length * 31 + 5);
    for (const [n, closed] of [[3, true], [6, true], [5, false], [9, false], [12, true]]) {
      const ids = Array.from({ length: n }, () => routableNodes[Math.floor(rand() * routableNodes.length)].id);
      const plan = planStops(graph, ids, { closed });
      expect(plan.error).toBeUndefined();
      const { optimized, nearestNeighbor: nn, original, exact } = plan;

      expect(isPermutation(optimized.order, n)).toBe(true);
      expect(optimized.order[0]).toBe(0);
      if (!closed) expect(optimized.order.at(-1)).toBe(n - 1);
      expect(optimized.distance).toBeLessThanOrEqual(nn.distance + 1e-9);
      if (exact) expect(optimized.distance).toBeGreaterThanOrEqual(exact.distance - 1e-9);

      // Distances are re-measured independently with A*.
      const leg = (i, j) => aStar(graph, ids[i], ids[j]).distance;
      const measure = (order) => order.slice(0, closed ? n : n - 1).reduce((sum, from, k) => sum + leg(from, order[(k + 1) % n]), 0);
      expect(original.distance).toBeCloseTo(measure(original.order), 6);
      expect(optimized.distance).toBeCloseTo(measure(optimized.order), 6);
      expect(plan.legs.reduce((sum, l) => sum + l.distance, 0)).toBeCloseTo(optimized.distance, 6);

      // One continuous road path from the start to the end of the route.
      expect(plan.path[0]).toBe(ids[0]);
      expect(plan.path.at(-1)).toBe(closed ? ids[0] : ids[n - 1]);
      let walked = 0;
      for (let i = 0; i + 1 < plan.path.length; i++) {
        const w = graph.getNeighbors(plan.path[i]).filter(e => e.node === plan.path[i + 1]).map(e => e.weight);
        expect(w.length).toBeGreaterThan(0);
        walked += Math.min(...w);
      }
      expect(walked).toBeCloseTo(optimized.distance, 6);
    }
  });
});

describe('planStops guard', () => {
  test('reports a stop that cannot be reached instead of returning an invalid route', () => {
    const Graph = require('../dsa/graph');
    const g = new Graph();
    ['A', 'B', 'C'].forEach((id, i) => g.addNode(id, i * 0.001, 0));
    g.addEdge('A', 'B', 200);
    g.addEdge('B', 'C', 200, true); // C is a dead end
    expect(planStops(g, ['A', 'B', 'C'], { closed: true }).error).toMatch(/cannot be reached/);
  });
});
