const MinHeap = require('../dsa/heap');
const Graph = require('../dsa/graph');
const { dijkstra, aStar, dijkstraToMany } = require('../dsa/shortestPath');

// Deterministic random numbers so a failure can be reproduced.
function rng(seed) {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

// Independent reference: Bellman-Ford over the edge list (no heap, no early exit).
function bellmanFord(graph, start) {
  const dist = new Map(graph.ids.map(id => [id, Infinity]));
  dist.set(start, 0);
  for (let round = 0; round < graph.size; round++) {
    let changed = false;
    for (const [from, edges] of graph.adjacencyList) {
      const d = dist.get(from);
      if (d === Infinity) continue;
      for (const { node, weight } of edges) {
        if (d + weight < dist.get(node)) {
          dist.set(node, d + weight);
          changed = true;
        }
      }
    }
    if (!changed) break;
  }
  return dist;
}

// Cheapest directed edge from -> to, or undefined if there is none.
const edgeWeight = (graph, from, to) => {
  const ws = graph.getNeighbors(from).filter(e => e.node === to).map(e => e.weight);
  return ws.length ? Math.min(...ws) : undefined;
};

// The path must be made of real directed edges and add up to the reported distance.
function expectValidPath(graph, result, start, goal) {
  expect(result.path[0]).toBe(start);
  expect(result.path.at(-1)).toBe(goal);
  let walked = 0;
  for (let i = 0; i + 1 < result.path.length; i++) {
    const w = edgeWeight(graph, result.path[i], result.path[i + 1]);
    expect(w).toBeDefined();
    walked += w;
  }
  expect(result.distance).toBeCloseTo(walked, 9);
}

// Planar graph with Euclidean coordinates: weights are at least the straight-line length, so the
// Euclidean distance is a consistent A* heuristic. Some edges are one-way, some nodes isolated.
function randomPlanarGraph(seed, n = 40, edges = 90) {
  const rand = rng(seed);
  const g = new Graph();
  for (let i = 0; i < n; i++) g.addNode(`n${i}`, rand() * 100, rand() * 100);
  for (let k = 0; k < edges; k++) {
    const a = `n${Math.floor(rand() * n)}`;
    const b = `n${Math.floor(rand() * n)}`;
    if (a === b) continue;
    const [pa, pb] = [g.getNode(a), g.getNode(b)];
    const length = Math.hypot(pa.x - pb.x, pa.y - pb.y);
    g.addEdge(a, b, length * (1 + rand()), rand() < 0.4);
  }
  return g;
}
const euclid = (graph, goal) => {
  const t = graph.getNode(goal);
  return id => {
    const p = graph.getNode(id);
    return Math.hypot(p.x - t.x, p.y - t.y);
  };
};

describe('MinHeap', () => {
  test('pops numbers in sorted order', () => {
    const heap = new MinHeap();
    [5, 3, 8, 1, 9, 2, 2, 7].forEach(v => heap.push(v));
    const out = [];
    while (!heap.isEmpty()) out.push(heap.pop());
    expect(out).toEqual([1, 2, 2, 3, 5, 7, 8, 9]);
  });

  test('interleaved pushes and pops always return the current minimum (vs. a sorted array)', () => {
    const rand = rng(42);
    const heap = new MinHeap(e => e.priority);
    const reference = [];
    for (let i = 0; i < 5000; i++) {
      if (rand() < 0.6 || reference.length === 0) {
        const priority = Math.floor(rand() * 1000);
        heap.push({ priority });
        reference.push(priority);
      } else {
        reference.sort((a, b) => a - b);
        expect(heap.pop().priority).toBe(reference.shift());
      }
      expect(heap.size()).toBe(reference.length);
    }
  });

  test('peek does not remove; pop on an empty heap returns undefined', () => {
    const heap = new MinHeap();
    heap.push(4);
    expect(heap.peek()).toBe(4);
    expect(heap.size()).toBe(1);
    heap.pop();
    expect(heap.pop()).toBeUndefined();
    expect(heap.isEmpty()).toBe(true);
  });
});

describe('Graph', () => {
  test('directed edges go one way, undirected both ways', () => {
    const g = new Graph();
    ['A', 'B', 'C'].forEach((id, i) => g.addNode(id, i, 0));
    g.addEdge('A', 'B', 1, true);
    g.addEdge('B', 'C', 2, false);
    expect(g.getNeighbors('A')).toEqual([{ node: 'B', weight: 1 }]);
    expect(g.getNeighbors('B')).toEqual([{ node: 'C', weight: 2 }]);
    expect(g.getNeighbors('C')).toEqual([{ node: 'B', weight: 2 }]);
  });

  test('nodes get dense indexes in insertion order; duplicates are ignored', () => {
    const g = new Graph();
    g.addNode('x', 0, 0);
    g.addNode('y', 1, 1);
    g.addNode('x', 5, 5);
    expect(g.size).toBe(2);
    expect(g.getNode('y').index).toBe(1);
    expect(g.ids).toEqual(['x', 'y']);
  });

  test.each([[-1], [NaN], [Infinity]])('rejects edge weight %p', (w) => {
    const g = new Graph();
    g.addNode('A', 0, 0);
    g.addNode('B', 1, 0);
    expect(() => g.addEdge('A', 'B', w)).toThrow(/invalid weight/);
  });

  test('rejects edges to unknown nodes', () => {
    const g = new Graph();
    g.addNode('A', 0, 0);
    expect(() => g.addEdge('A', 'Z', 1)).toThrow(/unknown node/);
  });

  test('largest strongly connected component ignores one-way dead ends', () => {
    const g = Graph.generateGridGraph(3, 3);
    expect(g.largestStronglyConnectedComponent().size).toBe(9);
    g.addNode('stub', 9, 9);
    g.addEdge('2,2', 'stub', 1, true); // can enter, never leave
    expect(g.largestStronglyConnectedComponent().has('stub')).toBe(false);
  });
});

describe('Dijkstra and A* against Bellman-Ford on random directed graphs', () => {
  for (let seed = 1; seed <= 40; seed++) {
    test(`graph ${seed}: same distances for every reachable pair, null for unreachable`, () => {
      const g = randomPlanarGraph(seed);
      const starts = g.ids.slice(0, 6);
      for (const start of starts) {
        const reference = bellmanFord(g, start);
        for (const goal of g.ids) {
          const d = dijkstra(g, start, goal);
          const a = aStar(g, start, goal, { heuristic: euclid });
          const expected = reference.get(goal);
          if (expected === Infinity) {
            expect(d).toMatchObject({ distance: null, path: [] });
            expect(a).toMatchObject({ distance: null, path: [] });
          } else {
            expect(d.distance).toBeCloseTo(expected, 9);
            expect(a.distance).toBeCloseTo(expected, 9);
            expectValidPath(g, d, start, goal);
            expectValidPath(g, a, start, goal);
          }
        }
      }
    });
  }
});

describe('shortest-path edge cases', () => {
  const line = () => {
    const g = new Graph();
    ['A', 'B', 'C', 'D'].forEach((id, i) => g.addNode(id, i, 0));
    return g;
  };

  test('start equals goal: distance 0, path of one node', () => {
    const g = line();
    expect(dijkstra(g, 'A', 'A')).toMatchObject({ distance: 0, path: ['A'], nodesVisited: 1 });
    expect(aStar(g, 'A', 'A', { heuristic: euclid })).toMatchObject({ distance: 0, path: ['A'] });
  });

  test('a one-way street is never driven backwards: the route goes around', () => {
    const g = line();
    g.addEdge('A', 'B', 1, true); // one-way A -> B
    g.addEdge('B', 'C', 5, false);
    g.addEdge('C', 'A', 5, false);
    expect(dijkstra(g, 'A', 'B')).toMatchObject({ distance: 1, path: ['A', 'B'] });
    expect(dijkstra(g, 'B', 'A')).toMatchObject({ distance: 10, path: ['B', 'C', 'A'] });
    expect(aStar(g, 'B', 'A', { heuristic: euclid })).toMatchObject({ distance: 10, path: ['B', 'C', 'A'] });
  });

  test('disconnected components: no path, the search ends', () => {
    const g = line();
    g.addEdge('A', 'B', 1);
    g.addEdge('C', 'D', 1);
    const result = dijkstra(g, 'A', 'D');
    expect(result).toMatchObject({ distance: null, path: [], nodesVisited: 2 });
  });

  test('zero-weight edges and cycles terminate with the right distance', () => {
    const g = line();
    g.addEdge('A', 'B', 0);
    g.addEdge('B', 'C', 0);
    g.addEdge('C', 'A', 0);
    g.addEdge('C', 'D', 3);
    expect(dijkstra(g, 'A', 'D').distance).toBe(3);
  });

  test('a cheaper path found later replaces the first one found (no premature settle)', () => {
    const g = line();
    g.addEdge('A', 'D', 10, true);
    g.addEdge('A', 'B', 1, true);
    g.addEdge('B', 'C', 1, true);
    g.addEdge('C', 'D', 1, true);
    expect(dijkstra(g, 'A', 'D')).toMatchObject({ distance: 3, path: ['A', 'B', 'C', 'D'] });
  });

  test('unknown start or goal is an error, not an empty result', () => {
    const g = line();
    expect(() => dijkstra(g, 'A', 'Z')).toThrow();
    expect(() => aStar(g, 'Z', 'A')).toThrow();
  });

  test('A* explores fewer nodes than Dijkstra across a grid', () => {
    const g = Graph.generateGridGraph(20, 20);
    const manhattan = (graph, goal) => {
      const t = graph.getNode(goal);
      return id => Math.abs(graph.getNode(id).x - t.x) + Math.abs(graph.getNode(id).y - t.y);
    };
    const d = dijkstra(g, '0,0', '10,19');
    const a = aStar(g, '0,0', '10,19', { heuristic: manhattan });
    expect(a.distance).toBe(29);
    expect(d.distance).toBe(29);
    expect(a.nodesVisited).toBeLessThan(d.nodesVisited);
  });
});

describe('search traces', () => {
  const g = randomPlanarGraph(7, 60, 160);
  const reference = bellmanFord(g, 'n0');
  const goal = g.ids.filter(id => reference.get(id) < Infinity).at(-1);

  test.each([['Dijkstra', (s, t) => dijkstra(g, s, t, { trace: true })], ['A*', (s, t) => aStar(g, s, t, { trace: true, heuristic: euclid })]])(
    '%s: order, parents and discovery steps are consistent', (_, run) => {
      const { trace, nodesVisited, distance } = run('n0', goal);
      const index = id => g.getNode(id).index;
      expect(trace.order).toHaveLength(nodesVisited);
      expect(trace.order[0]).toBe(index('n0'));
      expect(trace.order.at(-1)).toBe(index(goal));
      expect(new Set(trace.order).size).toBe(trace.order.length); // each node settled once
      expect(distance).toBeCloseTo(reference.get(goal), 9);

      const settledAt = new Map(trace.order.map((node, k) => [node, k]));
      trace.parents.forEach((parent, k) => {
        if (k === 0) return expect(parent).toBe(-1);
        expect(settledAt.get(parent)).toBeLessThan(k); // a parent is settled before its child
      });
      const discoveredAt = new Map();
      for (let i = 0; i < trace.discovered.length; i += 2) {
        expect(discoveredAt.has(trace.discovered[i])).toBe(false); // first discovery only
        discoveredAt.set(trace.discovered[i], trace.discovered[i + 1]);
      }
      for (const [node, k] of settledAt) expect(discoveredAt.get(node)).toBeLessThanOrEqual(k);
    });

  test('Dijkstra settles nodes in non-decreasing distance order', () => {
    const { trace } = dijkstra(g, 'n0', goal, { trace: true });
    const d = trace.order.map(i => reference.get(g.ids[i]));
    for (let k = 1; k < d.length; k++) expect(d[k]).toBeGreaterThanOrEqual(d[k - 1] - 1e-9);
  });

  test('tracing does not change the result', () => {
    const plain = dijkstra(g, 'n0', goal);
    const traced = dijkstra(g, 'n0', goal, { trace: true });
    expect(traced.path).toEqual(plain.path);
    expect(traced.nodesVisited).toBe(plain.nodesVisited);
    expect(plain.trace).toBeUndefined();
  });
});

describe('dijkstraToMany', () => {
  test('matches single-target Dijkstra for every target, null when unreachable', () => {
    for (let seed = 100; seed < 110; seed++) {
      const g = randomPlanarGraph(seed);
      const targets = g.ids.slice(0, 12);
      const results = dijkstraToMany(g, 'n0', targets);
      targets.forEach((target, i) => {
        const single = dijkstra(g, 'n0', target);
        expect(results[i].distance === null).toBe(single.distance === null);
        if (single.distance !== null) {
          expect(results[i].distance).toBeCloseTo(single.distance, 9);
          expectValidPath(g, results[i], 'n0', target);
        } else {
          expect(results[i].path).toEqual([]);
        }
      });
    }
  });
});
