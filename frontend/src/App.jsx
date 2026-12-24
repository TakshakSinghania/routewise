import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, Check, ChevronUp, Layers, Link2, Plus, Repeat, Trash2, X } from 'lucide-react';
import { api } from './api';
import MapView from './map/MapView';
import { COLORS } from './map/style';
import StopInput from './components/StopInput';
import RouteSummary from './components/RouteSummary';
import SearchPanel from './components/SearchPanel';
import OptimizePanel from './components/OptimizePanel';
import { buildTimeline, frameAt } from './lib/playback';
import { usePlayback } from './lib/usePlayback';
import { stopLabel } from './lib/format';
import {
  MAX_STOPS, addPoint, applyOrder, clearStop, decodeState, encodeState, insertEmpty, isFilled,
  keepInside, makeStop, moveStop, removeStop, replaceStop, swapEnds, initialStops,
} from './lib/stops';

const initialUrl = decodeState(window.location.search);
const PANEL_WIDTH = 400;
const TABS = [['route', 'Route'], ['search', 'Search replay'], ['optimize', 'Optimize']];
const useIsMobile = () => {
  const query = '(max-width: 767px)';
  const [mobile, setMobile] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const on = () => setMobile(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return mobile;
};

const pinLabel = ({ lat, lng }) => ({ label: 'Dropped pin', detail: `${lat.toFixed(5)}, ${lng.toFixed(5)}` });

export default function App() {
  const [cities, setCities] = useState({ status: 'loading', list: [], error: null });
  const [cityId, setCityId] = useState(initialUrl.cityId);
  const [stops, setStops] = useState(initialUrl.stops);
  const [roundTrip, setRoundTrip] = useState(initialUrl.roundTrip);
  const [algorithm, setAlgorithm] = useState(initialUrl.algorithm);
  const [tab, setTab] = useState('route');
  const [showNetwork, setShowNetwork] = useState(false);
  const [placing, setPlacing] = useState({}); // stop key (or 'new') -> true while snapping
  const [notice, setNotice] = useState(null); // { kind: 'error' | 'info', text }
  const [route, setRoute] = useState({ status: 'idle', data: null, error: null, key: null });
  const [optimization, setOptimization] = useState({ status: 'idle', data: null, error: null, key: null });
  const [networks, setNetworks] = useState({});
  const [mapStatus, setMapStatus] = useState({ state: 'loading' });
  const [sheetOpen, setSheetOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const isMobile = useIsMobile();

  // --- Cities ----------------------------------------------------------------------------
  const loadCities = useCallback(() => {
    setCities((c) => ({ ...c, status: 'loading', error: null }));
    api.cities()
      .then(({ cities: list }) => {
        setCities({ status: 'done', list, error: null });
        const chosen = list.find((c) => c.id === initialUrl.cityId) || list.find((c) => c.id === 'new_york') || list[0];
        setCityId(chosen.id);
        const { stops: kept, dropped } = keepInside(initialUrl.stops, chosen.bounds);
        if (dropped) {
          setStops(kept);
          setNotice({ kind: 'error', text: `Dropped ${dropped === 1 ? 'a stop' : `${dropped} stops`} from the link that ${dropped === 1 ? 'is' : 'are'} outside ${chosen.area || 'the routing area'}.` });
        }
      })
      .catch((e) => setCities({ status: 'error', list: [], error: e.message }));
  }, []);
  useEffect(loadCities, [loadCities]);
  const city = cities.list.find((c) => c.id === cityId) || null;

  const changeCity = (id) => {
    if (id === cityId) return;
    setCityId(id);
    setStops(initialStops());
    setNotice(null);
  };

  // --- Shareable URL -----------------------------------------------------------------------
  useEffect(() => {
    if (!cityId) return;
    window.history.replaceState(null, '', encodeState({ cityId, stops, roundTrip, algorithm }));
  }, [cityId, stops, roundTrip, algorithm]);

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setNotice({ kind: 'error', text: 'Could not copy the link. Copy it from the address bar instead.' });
    }
  };

  // --- Placing stops (every point is snapped to the road network by the server) -------------
  const place = async (point, slotKey) => {
    const busyKey = slotKey ?? 'new';
    setPlacing((p) => ({ ...p, [busyKey]: true }));
    setNotice(null);
    try {
      const snapped = await api.snap(cityId, point);
      const stop = makeStop({ label: point.label, detail: point.detail, lat: snapped.lat, lng: snapped.lng });
      setStops((current) => {
        if (slotKey == null) {
          const next = addPoint(current, stop, roundTrip);
          if (!next) setNotice({ kind: 'error', text: `A route can have at most ${MAX_STOPS} stops.` });
          return next || current;
        }
        const index = current.findIndex((s) => s.key === slotKey);
        return index === -1 ? current : replaceStop(current, index, stop);
      });
    } catch (e) {
      setNotice({ kind: 'error', text: e.message });
      if (slotKey != null) setStops((s) => [...s]); // puts a dragged marker back where its stop is
    } finally {
      setPlacing((p) => {
        const next = { ...p };
        delete next[busyKey];
        return next;
      });
    }
  };

  const onMapClick = (latlng) => {
    if (!city) return;
    if (!stops.some((s) => !isFilled(s)) && stops.length >= MAX_STOPS) {
      setNotice({ kind: 'error', text: `A route can have at most ${MAX_STOPS} stops.` });
      return;
    }
    place({ ...latlng, ...pinLabel(latlng) });
  };

  // A dragged stop is no longer the place it was named after, so it becomes a dropped pin.
  const onStopDrag = (key, latlng) => place({ ...latlng, ...pinLabel(latlng) }, key);

  // --- Route (recomputed whenever the filled stops change) ---------------------------------
  const filled = useMemo(() => stops.filter(isFilled), [stops]);
  const routeKey = city && filled.length >= 2 ? JSON.stringify([cityId, roundTrip, filled.map((s) => [s.lat, s.lng])]) : null;

  useEffect(() => {
    if (!routeKey) {
      setRoute({ status: 'idle', data: null, error: null, key: null });
      return undefined;
    }
    const controller = new AbortController();
    setRoute((r) => ({ ...r, status: 'loading', error: null }));
    const timer = setTimeout(() => {
      api.route(cityId, filled, roundTrip, controller.signal)
        .then((data) => setRoute({ status: 'done', data, error: null, key: routeKey }))
        .catch((e) => {
          if (e.name !== 'AbortError') setRoute({ status: 'error', data: null, error: e.message, key: routeKey });
        });
    }, 120);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
    // routeKey captures cityId, roundTrip and the filled coordinates.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeKey]);

  // An optimization belongs to one exact set of stops; it goes stale when they change.
  useEffect(() => {
    setOptimization((o) => (o.key === routeKey ? o : { status: 'idle', data: null, error: null, key: null }));
  }, [routeKey]);

  const freeStops = roundTrip ? filled.length - 1 : filled.length - 2;
  const canOptimize = freeStops >= 2;
  const requirement = roundTrip
    ? 'Add at least 3 stops to a round trip to optimize the order.'
    : 'Add at least 2 stops between the start and the destination to optimize the order (or make it a round trip).';

  const runOptimize = () => {
    const key = routeKey;
    setOptimization({ status: 'loading', data: null, error: null, key });
    api.optimize(cityId, filled, roundTrip)
      .then((data) => setOptimization((o) => (o.key === key ? { status: 'done', data, error: null, key } : o)))
      .catch((e) => setOptimization((o) => (o.key === key ? { status: 'error', data: null, error: e.message, key } : o)));
  };

  const applyOptimized = () => {
    setStops((current) => applyOrder(current, optimization.data.optimized.order));
    setTab('route');
  };

  // --- Road network (needed for the search replay and the graph overlay) -------------------
  const network = networks[cityId] || null;
  const needNetwork = Boolean(city) && (showNetwork || tab === 'search');
  useEffect(() => {
    if (!needNetwork || networks[cityId]) return undefined;
    const controller = new AbortController();
    api.network(cityId, controller.signal)
      .then((data) => setNetworks((n) => ({ ...n, [cityId]: data })))
      .catch((e) => {
        if (e.name !== 'AbortError') setNotice({ kind: 'error', text: `Could not load the road graph: ${e.message}` });
      });
    return () => controller.abort();
  }, [needNetwork, cityId, networks]);

  // --- Search replay -------------------------------------------------------------------------
  const routeData = route.status === 'done' ? route.data : route.data && route.key === routeKey ? route.data : null;
  const timeline = useMemo(
    () => (routeData && network && network.cityId === routeData.cityId ? buildTimeline(routeData.legs, algorithm, network.nodes.length / 2) : null),
    [routeData, network, algorithm],
  );
  const playback = usePlayback(timeline?.total ?? 0);
  const { restart } = playback;
  const searchOpen = tab === 'search';
  useEffect(() => {
    if (timeline) restart(searchOpen); // a fresh search replays when its tab is open
    // Only a new timeline or opening the tab restarts the replay.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timeline, searchOpen]);
  const frame = useMemo(() => (timeline ? frameAt(timeline, playback.t) : null), [timeline, playback.t]);

  // --- What the map draws --------------------------------------------------------------------
  const glyphs = useMemo(() => {
    const out = [];
    stops.forEach((s, i) => { if (isFilled(s)) out.push(stopLabel(i, stops.length, roundTrip)); });
    return out;
  }, [stops, roundTrip]);

  const markers = useMemo(() => stops.map((s, i) => ({
    ...s,
    glyph: stopLabel(i, stops.length, roundTrip),
    kind: i === 0 ? 'start' : !roundTrip && i === stops.length - 1 ? 'end' : 'via',
  })).filter(isFilled), [stops, roundTrip]);

  const optimizationShown = tab === 'optimize' && optimization.status === 'done';
  const mapRoutes = useMemo(() => {
    if (!routeData) return [];
    const legs = routeData.legs.map((leg, i) => ({ coords: leg[algorithm].path, done: !frame || !searchOpen || frame.steps[i] === timeline.parts[i].length }));
    if (optimizationShown) {
      return [...legs.map((l) => ({ coords: l.coords, kind: 'muted' })), { coords: optimization.data.path, kind: 'optimized' }];
    }
    return legs.filter((l) => l.done).map((l) => ({ coords: l.coords, kind: 'route' }));
  }, [routeData, algorithm, frame, searchOpen, timeline, optimizationShown, optimization.data]);

  const search = useMemo(
    () => (searchOpen && timeline && frame ? { timeline, frame, color: COLORS[algorithm] } : null),
    [searchOpen, timeline, frame, algorithm],
  );

  const routeFitCoords = useMemo(() => (routeData ? routeData.legs.flatMap((l) => l.dijkstra.path) : []), [routeData]);
  const fit = routeData
    ? { key: `route:${route.key}`, coords: routeFitCoords }
    : city ? { key: `city:${city.id}`, coords: city.bounds } : null;
  const padding = isMobile ? { left: 0, bottom: sheetOpen ? window.innerHeight * 0.6 : window.innerHeight * 0.38 } : { left: PANEL_WIDTH, bottom: 0 };

  // --- Render ----------------------------------------------------------------------------------
  if (cities.status === 'error') {
    return (
      <div className="fatal">
        <div>
          <Brand />
          <h1>The RouteWise server is not responding</h1>
          <p>{cities.error}</p>
          <p className="fine-print">Locally, start it with <code>npm run dev</code> in <code>backend/</code>.</p>
          <button type="button" className="btn primary" onClick={loadCities}>Try again</button>
        </div>
      </div>
    );
  }

  const stopRows = stops.map((stop, i) => {
    const kind = i === 0 ? 'start' : !roundTrip && i === stops.length - 1 ? 'end' : 'via';
    const placeholder = kind === 'start' ? 'Start' : kind === 'end' ? 'Destination' : `Stop ${i}`;
    return { stop, i, kind, placeholder };
  });

  return (
    <div className="app" data-sheet={sheetOpen ? 'open' : 'closed'}>
      <aside className="panel" aria-label="Route planner">
        <button type="button" className="sheet-handle" onClick={() => setSheetOpen((o) => !o)} aria-expanded={sheetOpen} aria-label={sheetOpen ? 'Collapse panel' : 'Expand panel'}>
          <span /><ChevronUp size={16} className="sheet-chevron" />
        </button>

        <header className="panel-head">
          <Brand />
          <div className="head-actions">
            <button type="button" className="icon-btn" onClick={copyLink} aria-label="Copy a link to this route" title="Copy link">
              {copied ? <Check size={16} /> : <Link2 size={16} />}
            </button>
          </div>
        </header>

        <div className="panel-scroll">
          <section className="planner">
            <label className="city-picker">
              <span className="field-label">Routing area</span>
              <select value={cityId || ''} onChange={(e) => changeCity(e.target.value)} disabled={!city}>
                {cities.list.map((c) => <option key={c.id} value={c.id}>{c.name} — {c.area}</option>)}
              </select>
            </label>

            <ol className="stops" aria-label="Stops">
              {stopRows.map(({ stop, i, kind, placeholder }) => (
                <li key={stop.key} className="stop-row">
                  <StopInput
                    stop={stop}
                    placeholder={placeholder}
                    cityId={cityId}
                    marker={{ kind, label: stopLabel(i, stops.length, roundTrip) }}
                    busy={Boolean(placing[stop.key])}
                    onPick={(point) => place(point, stop.key)}
                    onClear={() => setStops((s) => clearStop(s, i))}
                  />
                  <div className="row-actions">
                    <button type="button" className="mini-btn" onClick={() => setStops((s) => moveStop(s, i, -1))} disabled={i === 0} aria-label={`Move ${placeholder.toLowerCase()} up`}><ArrowUp size={14} /></button>
                    <button type="button" className="mini-btn" onClick={() => setStops((s) => moveStop(s, i, 1))} disabled={i === stops.length - 1} aria-label={`Move ${placeholder.toLowerCase()} down`}><ArrowDown size={14} /></button>
                    <button type="button" className="mini-btn" onClick={() => setStops((s) => removeStop(s, i))} disabled={stops.length <= 2 && !isFilled(stop)} aria-label={`Remove ${placeholder.toLowerCase()}`}><X size={14} /></button>
                  </div>
                </li>
              ))}
            </ol>

            <div className="planner-actions">
              <button type="button" className="btn ghost" onClick={() => setStops((s) => insertEmpty(s, roundTrip))} disabled={stops.length >= MAX_STOPS}>
                <Plus size={15} /> Add stop
              </button>
              <button type="button" className="btn ghost" onClick={() => setStops(swapEnds)} disabled={roundTrip} title="Swap start and destination">
                <ArrowUpDown size={15} /> Swap
              </button>
              <button type="button" className={`btn ghost toggle ${roundTrip ? 'on' : ''}`} aria-pressed={roundTrip} onClick={() => setRoundTrip((r) => !r)}>
                <Repeat size={15} /> Round trip
              </button>
              <button type="button" className="btn ghost" onClick={() => setStops(initialStops())} disabled={filled.length === 0}>
                <Trash2 size={15} /> Clear
              </button>
            </div>

            {notice && (
              <p className={`notice ${notice.kind}`} role={notice.kind === 'error' ? 'alert' : 'status'}>
                {notice.text}
                <button type="button" className="notice-close" onClick={() => setNotice(null)} aria-label="Dismiss">×</button>
              </p>
            )}
            {placing.new && <p className="notice info" role="status">Placing the point on the road network…</p>}
            {filled.length < 2 && !notice && (
              <p className="hint">
                Search for a place or click the map to add stops. Routing covers <strong>{city ? city.area : '…'}</strong>
                {city && <> ({city.nodes.toLocaleString('en-US')} road nodes from OpenStreetMap)</>}.
              </p>
            )}
          </section>

          <nav className="tabs" role="tablist" aria-label="Results">
            {TABS.map(([key, label]) => (
              <button key={key} type="button" role="tab" id={`tab-${key}`} aria-selected={tab === key} aria-controls={`tabpanel-${key}`} onClick={() => setTab(key)}>
                {label}
              </button>
            ))}
          </nav>

          <section className="tab-body" role="tabpanel" id={`tabpanel-${tab}`} aria-labelledby={`tab-${tab}`} aria-busy={route.status === 'loading'}>
            {route.status === 'loading' && <div className="progress" aria-label="Calculating route" />}
            {route.status === 'error' && (
              <p className="inline-error" role="alert">{route.error}</p>
            )}
            {!routeData && route.status !== 'error' && tab !== 'optimize' && (
              <p className="empty-hint">{route.status === 'loading' ? 'Calculating the route…' : 'Add a start and a destination to see the route.'}</p>
            )}
            {tab === 'route' && routeData && <RouteSummary route={routeData} algorithm={algorithm} glyphs={glyphs} />}
            {tab === 'search' && routeData && (timeline && frame
              ? <SearchPanel route={routeData} algorithm={algorithm} onAlgorithm={setAlgorithm} playback={playback} frame={frame} timeline={timeline} />
              : <p className="empty-hint">Loading the road graph…</p>)}
            {tab === 'optimize' && (
              <OptimizePanel
                canOptimize={canOptimize && Boolean(routeKey)}
                requirement={requirement}
                state={optimization.key === routeKey ? optimization : { status: 'idle' }}
                onOptimize={runOptimize}
                onApply={applyOptimized}
                glyphs={glyphs}
                roundTrip={roundTrip}
              />
            )}
          </section>

          <footer className="panel-foot">
            <span>Road data © OpenStreetMap contributors (ODbL)</span>
            <a href="https://github.com/TakshakSinghania/routewise" target="_blank" rel="noreferrer">Source</a>
          </footer>
        </div>
      </aside>

      <main className="map-wrap">
        {city ? (
          <MapView
            city={city}
            stops={markers}
            routes={mapRoutes}
            network={network}
            showNetwork={showNetwork}
            search={search}
            fit={fit}
            padding={padding}
            onMapClick={onMapClick}
            onStopDrag={onStopDrag}
            onStatus={setMapStatus}
          />
        ) : <div className="rw-map map-skeleton" />}

        <div className="map-tools">
          <button type="button" className={`map-chip ${showNetwork ? 'on' : ''}`} aria-pressed={showNetwork} onClick={() => setShowNetwork((v) => !v)}>
            <Layers size={15} /> Road graph
          </button>
        </div>
        {showNetwork && (
          <div className="map-legend" aria-label="Road graph legend">
            <span><i style={{ background: COLORS.network }} />Two-way</span>
            <span><i style={{ background: COLORS.oneway }} />One-way</span>
          </div>
        )}
        {!city && <div className="map-status" role="status">Connecting to the server… it can take a minute or two to wake up.</div>}
        {mapStatus.state === 'loading' && city && <div className="map-status">Loading map…</div>}
        {mapStatus.state === 'error' && <div className="map-status error" role="alert">The map could not be loaded. Routing still works from the search boxes.</div>}
        {mapStatus.fallback && <div className="map-status subtle">Custom basemap unavailable; showing standard OpenStreetMap tiles.</div>}
      </main>
    </div>
  );
}

function Brand() {
  return (
    <a className="brand" href="/" aria-label="RouteWise home">
      <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="6" cy="18" r="3" fill="currentColor" />
        <circle cx="18" cy="6" r="3" fill="none" stroke="currentColor" strokeWidth="2" />
        <path d="M8.5 16.2 L11 13 L13 13.5 L15.6 8.2" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span>RouteWise</span>
    </a>
  );
}
