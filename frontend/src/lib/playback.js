/**
 * Replay model for shortest-path searches. The API sends, per leg and algorithm, a trace:
 *   order[k]    node index settled at step k
 *   parents[k]  node it was reached from (-1 for the leg's start)
 *   discovered  flat [node, step, ...] in the order nodes first entered the frontier; the node
 *               became visible once `step` nodes had been settled (so steps never decrease)
 * Legs play one after another on a single timeline of t = 0..total settled nodes.
 */

export function buildTimeline(legs, algorithm, nodeCount) {
  let offset = 0;
  const parts = legs.map((leg) => {
    const run = leg[algorithm];
    const { order, parents, discovered } = run.trace;
    const settledAt = new Int32Array(nodeCount).fill(-1);
    order.forEach((node, k) => { settledAt[node] = k; });
    const part = { start: offset, length: order.length, order, parents, discovered, settledAt, path: run.path };
    offset += order.length;
    return part;
  });
  return { parts, total: offset };
}

// Number of discovered entries visible after `step` settles (binary search: steps are sorted).
export function discoveredCount(discovered, step) {
  let lo = 0;
  let hi = discovered.length / 2;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (discovered[mid * 2 + 1] <= step) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

// Node indexes in the frontier (discovered, not yet settled) after `step` settles of one leg.
export function frontierAt(part, step) {
  const out = [];
  const visible = discoveredCount(part.discovered, step);
  for (let i = 0; i < visible; i++) {
    const node = part.discovered[i * 2];
    const at = part.settledAt[node];
    if (at === -1 || at >= step) out.push(node);
  }
  return out;
}

/**
 * What the map shows at time t: for each leg how many of its nodes are settled, which leg is
 * active, and the counters for the panel.
 */
export function frameAt(timeline, t) {
  const clamped = Math.max(0, Math.min(Math.floor(t), timeline.total));
  const steps = timeline.parts.map((part) => Math.max(0, Math.min(clamped - part.start, part.length)));
  const running = steps.findIndex((s, i) => s < timeline.parts[i].length);
  const active = running === -1 ? timeline.parts.length - 1 : running; // the leg being searched now
  const part = timeline.parts[active];
  const frontier = part ? frontierAt(part, steps[active]) : [];
  return {
    t: clamped,
    steps,
    active,
    frontier,
    settled: clamped,
    done: clamped >= timeline.total,
    legsDone: steps.filter((s, i) => s === timeline.parts[i].length).length,
  };
}
