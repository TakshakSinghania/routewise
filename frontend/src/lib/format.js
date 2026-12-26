export function formatDistance(metres) {
  if (metres == null || !Number.isFinite(metres)) return '—';
  if (Math.round(metres) < 1000) return `${Math.round(metres)} m`; // 999.5 m rounds up to 1.00 km
  return `${(metres / 1000).toFixed(metres < 10000 ? 2 : 1)} km`;
}

// Algorithm timings are often well under a millisecond; show enough digits to be meaningful.
export function formatMs(ms) {
  if (ms == null || !Number.isFinite(ms)) return '—';
  if (ms < 0.01) return '<0.01 ms';
  if (ms < 1) return `${ms.toFixed(2)} ms`;
  if (ms < 100) return `${ms.toFixed(1)} ms`;
  return `${Math.round(ms)} ms`;
}

export const formatCount = (n) => (n == null ? '—' : n.toLocaleString('en-US'));

export function formatPercent(fraction) {
  if (!Number.isFinite(fraction)) return '—';
  const pct = fraction * 100;
  return `${pct < 10 && pct > 0 ? pct.toFixed(1) : Math.round(pct)}%`;
}

// Marker letters: A for the start, B for the destination, 1..n in between (round trips have no B).
export function stopLabel(index, count, roundTrip) {
  if (index === 0) return 'A';
  if (!roundTrip && index === count - 1) return 'B';
  return String(index);
}

export const ALGORITHMS = {
  dijkstra: { name: 'Dijkstra', short: 'Dijkstra' },
  astar: { name: 'A* search', short: 'A*' },
};

export const totals = (legs, algorithm) => legs.reduce(
  (sum, leg) => ({ nodes: sum.nodes + leg[algorithm].nodesVisited, timeMs: sum.timeMs + leg[algorithm].timeMs }),
  { nodes: 0, timeMs: 0 },
);
