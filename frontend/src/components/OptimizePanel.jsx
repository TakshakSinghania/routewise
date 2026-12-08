import { Sparkles } from 'lucide-react';
import { formatDistance, formatMs, formatPercent } from '../lib/format';

function OrderChips({ order, glyphs, roundTrip }) {
  const seq = roundTrip ? [...order, order[0]] : order;
  return (
    <span className="order-chips">
      {seq.map((i, k) => (
        <span key={k} className="order-chip-wrap">
          {k > 0 && <span className="leg-arrow" aria-hidden="true">→</span>}
          <span className="mini-glyph">{glyphs[i]}</span>
        </span>
      ))}
    </span>
  );
}

// 2-opt progress: total distance after each accepted move.
function Sparkline({ steps }) {
  if (steps.length < 2) return null;
  const w = 280;
  const h = 44;
  const values = steps.map((s) => s.distance);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const x = (i) => (i / (values.length - 1)) * w;
  const y = (v) => (max === min ? h / 2 : 4 + ((max - v) / (max - min)) * (h - 8));
  const d = values.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  return (
    <figure className="sparkline">
      <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" role="img" aria-label={`2-opt shortened the route in ${values.length - 1} moves, from ${formatDistance(max)} to ${formatDistance(min)}`}>
        <path d={d} />
        {values.map((v, i) => <circle key={i} cx={x(i)} cy={y(v)} r="2.5" />)}
      </svg>
      <figcaption>2-opt: {values.length - 1} improving {values.length - 1 === 1 ? 'move' : 'moves'}, {formatDistance(max)} → {formatDistance(min)}</figcaption>
    </figure>
  );
}

export default function OptimizePanel({ canOptimize, requirement, state, onOptimize, onApply, glyphs, roundTrip }) {
  const { status, data, error } = state;

  if (!canOptimize) {
    return (
      <div className="optimize-panel">
        <p className="empty-hint">{requirement}</p>
        <Explainer />
      </div>
    );
  }

  if (status !== 'done') {
    return (
      <div className="optimize-panel">
        <p className="explain">Find a shorter order to visit your stops. The start{roundTrip ? '' : ' and destination'} stay fixed.</p>
        <button type="button" className="btn primary wide" onClick={onOptimize} disabled={status === 'loading'}>
          <Sparkles size={16} /> {status === 'loading' ? 'Optimizing…' : 'Optimize stop order'}
        </button>
        {status === 'error' && <p className="inline-error" role="alert">{error}</p>}
        <Explainer />
      </div>
    );
  }

  const { original, nearestNeighbor, optimized, exact } = data;
  const savedM = original.distance - optimized.distance;
  const savedPct = savedM / original.distance;
  const isBetter = savedM > 0.5;
  const gap = exact ? optimized.distance / exact.distance - 1 : null;
  const unchanged = optimized.order.every((v, i) => v === i);

  return (
    <div className="optimize-panel">
      <div className="headline">
        <span className="big-number">{formatDistance(optimized.distance)}</span>
        <span className="headline-sub">
          {isBetter ? <>saves <strong>{formatDistance(savedM)}</strong> ({formatPercent(savedPct)}) vs. your order of {formatDistance(original.distance)}</> : 'Your current order is already the shortest found.'}
        </span>
      </div>

      <div className="order-compare">
        <div><span className="oc-label">Your order</span><OrderChips order={original.order} glyphs={glyphs} roundTrip={roundTrip} /></div>
        <div><span className="oc-label">Optimized</span><OrderChips order={optimized.order} glyphs={glyphs} roundTrip={roundTrip} /></div>
      </div>

      {!unchanged && <button type="button" className="btn primary wide" onClick={onApply}>Use optimized order</button>}

      <table className="method-table">
        <thead><tr><th>Method</th><th>Distance</th><th>Time</th></tr></thead>
        <tbody>
          <tr><td>Your order</td><td>{formatDistance(original.distance)}</td><td>—</td></tr>
          <tr><td>Nearest Neighbor <span className="tag">greedy</span></td><td>{formatDistance(nearestNeighbor.distance)}</td><td>{formatMs(nearestNeighbor.timeMs)}</td></tr>
          <tr className="highlight"><td>+ 2-opt <span className="tag">local search</span></td><td>{formatDistance(optimized.distance)}</td><td>{formatMs(optimized.timeMs)}</td></tr>
          <tr>
            <td>Exact optimum <span className="tag">every order</span></td>
            {exact ? <><td>{formatDistance(exact.distance)}</td><td>{formatMs(exact.timeMs)}</td></> : <td colSpan={2} className="muted">skipped: over 8 movable stops</td>}
          </tr>
        </tbody>
      </table>

      <p className="fine-print">
        {gap !== null && (gap < 1e-9 ? '2-opt matched the exact optimum here. ' : `2-opt is ${formatPercent(gap)} above the exact optimum here. `)}
        All distances use the same road distance table, built with {data.stops.length} Dijkstra searches in {formatMs(data.matrixMs)}.
        Nearest Neighbor and 2-opt are heuristics: fast, but not guaranteed to be optimal.
      </p>
      <Sparkline steps={optimized.steps} />
    </div>
  );
}

function Explainer() {
  return (
    <details className="explainer">
      <summary>How the optimizer works</summary>
      <ol>
        <li><strong>Distance table.</strong> One Dijkstra search from each stop gives the road distance between every pair, one-way streets included (so A→B can differ from B→A).</li>
        <li><strong>Nearest Neighbor.</strong> Start at A and always drive to the closest stop not yet visited.</li>
        <li><strong>2-opt.</strong> Reverse any section of the route that makes the whole trip shorter, until no reversal helps.</li>
        <li><strong>Exact check.</strong> With up to 8 movable stops, every possible order is tried, to show how close the heuristic got.</li>
      </ol>
      <p>Choosing the best order is the travelling-salesperson problem, which has no known fast exact algorithm; that is why the heuristics exist.</p>
    </details>
  );
}
