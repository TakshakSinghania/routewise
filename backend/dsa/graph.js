/**
 * Weighted directed graph stored as an adjacency list (road networks are sparse).
 * Nodes carry coordinates: x = longitude, y = latitude. Each node also gets a dense index
 * (insertion order) so the API can refer to nodes by small integers.
 *
 * Space: O(V + E).
 */
class Graph {
  constructor() {
    this.nodes = new Map(); // id -> { id, x, y, index }
    this.adjacencyList = new Map(); // id -> [{ node, weight }]
    this.ids = []; // index -> id
  }

  addNode(id, x, y) {
    if (!this.nodes.has(id)) {
      this.nodes.set(id, { id, x, y, index: this.ids.length });
      this.adjacencyList.set(id, []);
      this.ids.push(id);
    }
  }

  // A directed edge node1 -> node2; with isDirected = false also node2 -> node1.
  // Edges to unknown nodes and negative or non-finite weights are rejected: Dijkstra and A*
  // are only correct for non-negative weights.
  addEdge(node1, node2, weight = 1, isDirected = false) {
    if (!this.nodes.has(node1) || !this.nodes.has(node2)) {
      throw new Error(`Edge ${node1} -> ${node2} refers to an unknown node.`);
    }
    if (!(Number.isFinite(weight) && weight >= 0)) {
      throw new Error(`Edge ${node1} -> ${node2} has invalid weight ${weight}.`);
    }
    this.adjacencyList.get(node1).push({ node: node2, weight });
    if (!isDirected) this.adjacencyList.get(node2).push({ node: node1, weight });
  }

  getNode(id) {
    return this.nodes.get(id);
  }

  getNeighbors(id) {
    return this.adjacencyList.get(id) || [];
  }

  getAllNodes() {
    return Array.from(this.nodes.values());
  }

  get size() {
    return this.ids.length;
  }

  /**
   * Largest strongly connected component: the biggest set of nodes where every node can
   * reach every other one along directed edges (and so get back again).
   * Kosaraju's algorithm with explicit stacks, so large road graphs cannot overflow the
   * call stack. Time O(V + E). Returns a Set of node ids; the graph is not modified.
   */
  largestStronglyConnectedComponent() {
    // Pass 1: record nodes in the order their depth-first search finishes (forward edges).
    const visited = new Set();
    const finishOrder = [];
    for (const start of this.nodes.keys()) {
      if (visited.has(start)) continue;
      visited.add(start);
      const stack = [[start, 0]]; // [node, index of the next edge to follow]
      while (stack.length > 0) {
        const top = stack[stack.length - 1];
        const edges = this.adjacencyList.get(top[0]);
        if (top[1] < edges.length) {
          const next = edges[top[1]++].node;
          if (!visited.has(next)) {
            visited.add(next);
            stack.push([next, 0]);
          }
        } else {
          finishOrder.push(top[0]);
          stack.pop();
        }
      }
    }

    // Pass 2: search the reversed edges in reverse finish order; each search finds one component.
    const reversed = new Map();
    for (const id of this.nodes.keys()) reversed.set(id, []);
    for (const [from, edges] of this.adjacencyList) {
      for (const { node } of edges) reversed.get(node).push(from);
    }
    const assigned = new Set();
    let largest = [];
    for (let i = finishOrder.length - 1; i >= 0; i--) {
      const root = finishOrder[i];
      if (assigned.has(root)) continue;
      assigned.add(root);
      const component = [];
      const stack = [root];
      while (stack.length > 0) {
        const id = stack.pop();
        component.push(id);
        for (const prev of reversed.get(id)) {
          if (!assigned.has(prev)) {
            assigned.add(prev);
            stack.push(prev);
          }
        }
      }
      if (component.length > largest.length) largest = component;
    }
    return new Set(largest);
  }

  // A rows x cols grid with two-way unit-weight edges; node "r,c" sits at x = c, y = r. For tests.
  static generateGridGraph(rows = 3, cols = 3) {
    const graph = new Graph();
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) graph.addNode(`${r},${c}`, c, r);
    }
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (r + 1 < rows) graph.addEdge(`${r},${c}`, `${r + 1},${c}`, 1, false);
        if (c + 1 < cols) graph.addEdge(`${r},${c}`, `${r},${c + 1}`, 1, false);
      }
    }
    return graph;
  }
}

module.exports = Graph;
