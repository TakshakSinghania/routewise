import { ALGORITHMS, formatCount, formatDistance, formatMs, totals } from '../lib/format';

export default function RouteSummary({ route, algorithm, glyphs }) {
  const { nodes, timeMs } = totals(route.legs, algorithm);
  const stopCount = route.stops.length;
  return (
    <div className="summary">
      <div className="headline">
        <span className="big-number">{formatDistance(route.distance)}</span>
        <span className="headline-sub">
          {route.roundTrip ? 'Round trip' : 'One way'} · {stopCount} stops · {route.legs.length} {route.legs.length === 1 ? 'leg' : 'legs'}
        </span>
      </div>

      <dl className="stat-row">
        <div><dt>Nodes settled</dt><dd>{formatCount(nodes)}</dd></div>
        <div><dt>Search time</dt><dd>{formatMs(timeMs)}</dd></div>
        <div><dt>Algorithm</dt><dd>{ALGORITHMS[algorithm].short}</dd></div>
      </dl>

      {route.legs.length > 1 && (
        <ol className="legs">
          {route.legs.map((leg, i) => (
            <li key={i}>
              <span className="leg-ends">
                <span className="mini-glyph">{glyphs[leg.from]}</span>
                <span className="leg-arrow" aria-hidden="true">→</span>
                <span className="mini-glyph">{glyphs[leg.to]}</span>
              </span>
              <span className="leg-dist">{formatDistance(leg.distance)}</span>
            </li>
          ))}
        </ol>
      )}

      <p className="fine-print">
        Distances follow the road network, respecting one-way streets. No travel time is shown: the
        road data carries no speed information, so any estimate would be invented.
      </p>
    </div>
  );
}
