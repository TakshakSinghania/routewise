import { Pause, Play, RotateCcw, SkipBack, SkipForward } from 'lucide-react';
import { COLORS } from '../map/style';
import { SPEEDS } from '../lib/usePlayback';
import { formatCount, formatDistance, formatMs } from '../lib/format';
import { ALGORITHMS, totals } from '../lib/format';

const EXPLAIN = {
  dijkstra: 'Expands outward in every direction, always settling the closest unsettled node next. It knows nothing about where the goal is.',
  astar: 'Ranks nodes by distance so far plus the straight-line distance still to go, so the search leans toward the goal. Same answer, fewer nodes.',
};

export default function SearchPanel({ route, algorithm, onAlgorithm, playback, frame, timeline }) {
  const both = { dijkstra: totals(route.legs, 'dijkstra'), astar: totals(route.legs, 'astar') };
  const maxNodes = Math.max(both.dijkstra.nodes, both.astar.nodes);
  const sameDistance = route.legs.every((leg) => Math.abs(leg.dijkstra.distance - leg.astar.distance) < 1e-6);
  const saved = 1 - both.astar.nodes / both.dijkstra.nodes;
  const { playing, speed } = playback;

  return (
    <div className="search-panel">
      <div className="segmented" role="radiogroup" aria-label="Shortest-path algorithm">
        {Object.entries(ALGORITHMS).map(([key, alg]) => (
          <button key={key} type="button" role="radio" aria-checked={algorithm === key} onClick={() => onAlgorithm(key)} style={{ '--alg': COLORS[key] }}>
            <span className="swatch" aria-hidden="true" />{alg.name}
          </button>
        ))}
      </div>
      <p className="explain">{EXPLAIN[algorithm]}</p>

      <div className="player">
        <div className="player-buttons">
          <button type="button" className="icon-btn" onClick={playback.reset} aria-label="Reset to the start"><RotateCcw size={16} /></button>
          <button type="button" className="icon-btn" onClick={() => playback.step(-1)} aria-label="Step back one node"><SkipBack size={16} /></button>
          <button type="button" className="icon-btn primary" onClick={playing ? playback.pause : playback.play} aria-label={playing ? 'Pause' : 'Play'}>
            {playing ? <Pause size={16} /> : <Play size={16} />}
          </button>
          <button type="button" className="icon-btn" onClick={() => playback.step(1)} aria-label="Step forward one node"><SkipForward size={16} /></button>
          <label className="speed">
            <span className="visually-hidden">Speed</span>
            <select value={speed} onChange={(e) => playback.setSpeed(Number(e.target.value))}>
              {SPEEDS.map((s) => <option key={s} value={s}>{s}×</option>)}
            </select>
          </label>
        </div>
        <input
          type="range"
          className="scrubber"
          min={0}
          max={timeline.total}
          step={1}
          value={Math.floor(frame.t)}
          onChange={(e) => playback.seek(Number(e.target.value))}
          aria-label="Search progress"
          style={{ '--progress': `${(frame.t / Math.max(1, timeline.total)) * 100}%`, '--alg': COLORS[algorithm] }}
        />
        <dl className="live-stats" aria-live="off">
          <div><dt>Settled</dt><dd>{formatCount(frame.settled)}<span className="of"> / {formatCount(timeline.total)}</span></dd></div>
          <div><dt>Frontier</dt><dd>{formatCount(frame.frontier.length)}</dd></div>
          <div><dt>Leg</dt><dd>{Math.min(frame.active + 1, timeline.parts.length)}<span className="of"> / {timeline.parts.length}</span></dd></div>
        </dl>
      </div>

      <div className="legend" aria-label="Legend">
        <span><i className="lg-dot" style={{ background: COLORS[algorithm] }} />Settled node</span>
        <span><i className="lg-line" style={{ background: COLORS[algorithm] }} />Search tree</span>
        <span><i className="lg-ring" style={{ background: COLORS[algorithm] }} />Frontier</span>
      </div>

      <section className="compare" aria-label="Dijkstra and A* compared">
        <h3>Same route, two searches</h3>
        {Object.entries(ALGORITHMS).map(([key, alg]) => (
          <div key={key} className="compare-row" data-active={algorithm === key}>
            <span className="compare-name">{alg.short}</span>
            <span className="bar"><span style={{ width: `${(both[key].nodes / maxNodes) * 100}%`, background: COLORS[key] }} /></span>
            <span className="compare-val">{formatCount(both[key].nodes)} nodes</span>
            <span className="compare-time">{formatMs(both[key].timeMs)}</span>
          </div>
        ))}
        <p className="fine-print">
          {sameDistance ? `Both found the same shortest distance, ${formatDistance(route.distance)}. ` : 'The two searches disagree on distance — this should never happen. '}
          {saved > 0 ? `A* settled ${Math.round(saved * 100)}% fewer nodes.` : 'A* saved nothing on this route.'}
          {' '}Times are single measured runs on the server; sub-millisecond values vary from run to run.
        </p>
      </section>
    </div>
  );
}
