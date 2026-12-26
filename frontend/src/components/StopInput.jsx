import { useEffect, useId, useRef, useState } from 'react';
import { api } from '../api';

const COORDS = /^\s*(-?\d{1,2}(?:\.\d+)?)\s*[,\s]\s*(-?\d{1,3}(?:\.\d+)?)\s*$/;

// "40.7128, -74.0060" typed into the box; null unless both numbers are valid coordinates.
function parseCoordinates(text) {
  const m = COORDS.exec(text);
  if (!m) return null;
  const lat = Number(m[1]);
  const lng = Number(m[2]);
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
}

/**
 * Place search box with suggestions (ARIA combobox). Picking a suggestion, typed coordinates,
 * or a map click fills the stop; the parent snaps it to the road network.
 */
export default function StopInput({ stop, placeholder, cityId, marker, busy, onPick, onClear }) {
  const [text, setText] = useState(stop.label);
  const [results, setResults] = useState([]);
  const [status, setStatus] = useState('idle'); // idle | loading | done | error
  const [message, setMessage] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const listId = useId();
  const editing = useRef(false);

  // Show the stop's name whenever it changes from outside (map click, drag, reorder), and once a
  // pick has been placed or rejected, so a rejected place does not stay in the box.
  useEffect(() => {
    if (!editing.current && !busy) setText(stop.label);
  }, [stop.label, busy]);

  const coords = parseCoordinates(text);
  const query = text.trim();
  const shouldSearch = editing.current && open && !coords && query.length >= 2 && query !== stop.label;

  useEffect(() => {
    if (!shouldSearch) return undefined;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setStatus('loading');
      try {
        const data = await api.geocode(cityId, query, controller.signal);
        setResults(data.results);
        setStatus('done');
        setActive(data.results.length ? 0 : -1);
      } catch (e) {
        if (e.name === 'AbortError') return;
        setResults([]);
        setStatus('error');
        setMessage(e.message);
      }
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [shouldSearch, query, cityId]);

  const options = coords ? [{ id: 'coords', name: `${coords.lat}, ${coords.lng}`, detail: 'Coordinates', ...coords }] : shouldSearch ? results : [];

  const pick = (option) => {
    editing.current = false;
    setOpen(false);
    setResults([]);
    setText(option.id === 'coords' ? 'Dropped pin' : option.name);
    onPick({ label: option.id === 'coords' ? 'Dropped pin' : option.name, detail: option.detail, lat: option.lat, lng: option.lng });
  };

  const onKeyDown = (e) => {
    if (e.key === 'ArrowDown' && options.length) {
      e.preventDefault();
      setOpen(true);
      setActive((i) => (i + 1) % options.length);
    } else if (e.key === 'ArrowUp' && options.length) {
      e.preventDefault();
      setActive((i) => (i <= 0 ? options.length - 1 : i - 1));
    } else if (e.key === 'Enter' && open && options[active >= 0 ? active : 0]) {
      e.preventDefault();
      pick(options[active >= 0 ? active : 0]);
    } else if (e.key === 'Escape') {
      editing.current = false;
      setOpen(false);
      setText(stop.label);
    }
  };

  const showList = open && editing.current && (options.length > 0 || (shouldSearch && status !== 'idle'));

  return (
    <div className="stop-input">
      <span className="stop-glyph" data-kind={marker.kind} aria-hidden="true">{marker.label}</span>
      <div className="stop-field">
        <input
          value={text}
          placeholder={placeholder}
          aria-label={placeholder}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={showList}
          aria-controls={listId}
          aria-activedescendant={showList && active >= 0 ? `${listId}-${active}` : undefined}
          autoComplete="off"
          spellCheck="false"
          onChange={(e) => {
            editing.current = true;
            setText(e.target.value);
            setOpen(true);
            setStatus('idle');
          }}
          onFocus={(e) => e.target.select()}
          onBlur={() => {
            // Leave time for a click on a suggestion to land.
            setTimeout(() => {
              setOpen(false);
              if (editing.current) {
                editing.current = false;
                setText(stop.label);
              }
            }, 150);
          }}
          onKeyDown={onKeyDown}
        />
        {busy && <span className="spinner" aria-label="Placing on the road network" />}
        {stop.lat !== null && !busy && (
          <button type="button" className="field-clear" aria-label={`Clear ${placeholder.toLowerCase()}`} onClick={onClear}>×</button>
        )}
        {showList && (
          <ul className="suggestions" id={listId} role="listbox">
            {options.map((o, i) => (
              <li
                key={o.id}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === active}
                className={i === active ? 'active' : ''}
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => setActive(i)}
                onClick={() => pick(o)}
              >
                <span className="s-name">{o.name}</span>
                {o.detail && <span className="s-detail">{o.detail}</span>}
              </li>
            ))}
            {options.length === 0 && status === 'loading' && <li className="s-note">Searching…</li>}
            {options.length === 0 && status === 'done' && <li className="s-note">No places found inside the routing area.</li>}
            {status === 'error' && <li className="s-note s-error" role="alert">{message}</li>}
          </ul>
        )}
      </div>
    </div>
  );
}
