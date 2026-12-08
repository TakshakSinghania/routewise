import { useEffect, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { COLORS, loadBasemapStyle } from './style';
import { SearchOverlay } from './searchOverlay';

// MapLibre looks for its worker next to its own module file, which bundlers move; point it at
// the worker file Vite serves (dev) or emits as an asset (build).
maplibregl.setWorkerUrl(workerUrl);

const EMPTY = { type: 'FeatureCollection', features: [] };
const line = (coords, properties) => ({ type: 'Feature', properties, geometry: { type: 'LineString', coordinates: coords.map(([lat, lng]) => [lng, lat]) } });

// Dims everything outside the routing area: the world with the area cut out of it.
function areaMask([[minLat, minLng], [maxLat, maxLng]]) {
  const hole = [[minLng, minLat], [maxLng, minLat], [maxLng, maxLat], [minLng, maxLat], [minLng, minLat]];
  return {
    type: 'FeatureCollection',
    features: [
      { type: 'Feature', properties: { kind: 'mask' }, geometry: { type: 'Polygon', coordinates: [[[-180, -85], [180, -85], [180, 85], [-180, 85], [-180, -85]], hole] } },
      { type: 'Feature', properties: { kind: 'edge' }, geometry: { type: 'LineString', coordinates: hole } },
    ],
  };
}

function networkFeatures(network) {
  const { nodes, segments } = network;
  const features = [];
  for (let i = 0; i < segments.length; i += 3) {
    const [a, b, oneway] = [segments[i], segments[i + 1], segments[i + 2]];
    features.push({
      type: 'Feature',
      properties: { oneway },
      geometry: { type: 'LineString', coordinates: [[nodes[a * 2 + 1], nodes[a * 2]], [nodes[b * 2 + 1], nodes[b * 2]]] },
    });
  }
  return { type: 'FeatureCollection', features };
}

// A small chevron drawn once and used for direction arrows on routes and one-way roads.
function arrowImage() {
  const size = 32;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(11, 8);
  ctx.lineTo(21, 16);
  ctx.lineTo(11, 24);
  ctx.stroke();
  return ctx.getImageData(0, 0, size, size);
}

function addLayers(map) {
  const firstSymbol = map.getStyle().layers.find((l) => l.type === 'symbol')?.id; // keep labels above lines
  map.addImage('rw-arrow', arrowImage(), { pixelRatio: 2 });
  map.addSource('rw-area', { type: 'geojson', data: EMPTY });
  map.addSource('rw-network', { type: 'geojson', data: EMPTY });
  map.addSource('rw-routes', { type: 'geojson', data: EMPTY });

  map.addLayer({ id: 'rw-area-mask', type: 'fill', source: 'rw-area', filter: ['==', ['get', 'kind'], 'mask'], paint: { 'fill-color': '#1b1e24', 'fill-opacity': 0.07 } }, firstSymbol);
  map.addLayer({ id: 'rw-area-edge', type: 'line', source: 'rw-area', filter: ['==', ['get', 'kind'], 'edge'], paint: { 'line-color': '#1b1e24', 'line-opacity': 0.35, 'line-width': 1, 'line-dasharray': [3, 3] } }, firstSymbol);
  map.addLayer({ id: 'rw-network-twoway', type: 'line', source: 'rw-network', filter: ['==', ['get', 'oneway'], 0], layout: { visibility: 'none' }, paint: { 'line-color': COLORS.network, 'line-width': ['interpolate', ['linear'], ['zoom'], 13, 0.6, 17, 1.6], 'line-opacity': 0.55 } }, firstSymbol);
  map.addLayer({ id: 'rw-network-oneway', type: 'line', source: 'rw-network', filter: ['==', ['get', 'oneway'], 1], layout: { visibility: 'none' }, paint: { 'line-color': COLORS.oneway, 'line-width': ['interpolate', ['linear'], ['zoom'], 13, 0.8, 17, 2], 'line-opacity': 0.7 } }, firstSymbol);
  map.addLayer({ id: 'rw-route-muted', type: 'line', source: 'rw-routes', filter: ['==', ['get', 'kind'], 'muted'], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': COLORS.muted, 'line-width': 4, 'line-opacity': 0.7, 'line-dasharray': [1, 1.6] } }, firstSymbol);
  map.addLayer({ id: 'rw-route-casing', type: 'line', source: 'rw-routes', filter: ['!=', ['get', 'kind'], 'muted'], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': ['interpolate', ['linear'], ['zoom'], 13, 6, 17, 11] } }, firstSymbol);
  map.addLayer({ id: 'rw-route-line', type: 'line', source: 'rw-routes', filter: ['!=', ['get', 'kind'], 'muted'], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['match', ['get', 'kind'], 'optimized', COLORS.optimized, COLORS.route], 'line-width': ['interpolate', ['linear'], ['zoom'], 13, 3.5, 17, 7] } }, firstSymbol);
  map.addLayer({ id: 'rw-oneway-arrows', type: 'symbol', source: 'rw-network', filter: ['==', ['get', 'oneway'], 1], minzoom: 16, layout: { visibility: 'none', 'symbol-placement': 'line-center', 'icon-image': 'rw-arrow', 'icon-size': 0.55, 'icon-allow-overlap': true }, paint: { 'icon-opacity': 0.9 } });
  map.addLayer({ id: 'rw-route-arrows', type: 'symbol', source: 'rw-routes', filter: ['!=', ['get', 'kind'], 'muted'], layout: { 'symbol-placement': 'line', 'symbol-spacing': 90, 'icon-image': 'rw-arrow', 'icon-size': ['interpolate', ['linear'], ['zoom'], 13, 0.5, 17, 0.8], 'icon-allow-overlap': true, 'icon-rotation-alignment': 'map' } });
}

function markerElement() {
  const el = document.createElement('button');
  el.type = 'button';
  el.className = 'rw-marker';
  return el;
}

/**
 * The map. Everything it shows comes from props; it reports clicks and marker drags.
 *   stops:   filled stops with { key, lat, lng, label, glyph, kind: 'start' | 'via' | 'end' }
 *   routes:  [{ coords: [[lat, lng], ...], kind: 'route' | 'optimized' | 'muted' }]
 *   search:  { timeline, frame, color } replay drawn on a canvas overlay, or null
 *   fit:     { key, coords } - the map fits coords whenever key changes
 */
export default function MapView({ city, stops, routes, network, showNetwork, search, fit, padding, onMapClick, onStopDrag, onStatus }) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const overlayRef = useRef(null);
  const markersRef = useRef(new Map());
  const handlers = useRef({});
  const [ready, setReady] = useState(false);
  handlers.current = { onMapClick, onStopDrag, onStatus };

  useEffect(() => {
    let cancelled = false;
    let map;
    loadBasemapStyle().then(({ style, fallback }) => {
      if (cancelled) return;
      map = new maplibregl.Map({
        container: containerRef.current,
        style,
        bounds: city ? [[city.bounds[0][1], city.bounds[0][0]], [city.bounds[1][1], city.bounds[1][0]]] : undefined,
        fitBoundsOptions: { padding: 40 },
        dragRotate: false,
        pitchWithRotate: false,
        touchPitch: false,
        attributionControl: { compact: true },
        cooperativeGestures: false,
      });
      map.touchZoomRotate.disableRotation();
      map.keyboard.disableRotation();
      map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
      mapRef.current = map;
      let styled = false;
      // 'style.load', not 'load': 'load' also waits for every visible basemap tile, and dense
      // city tiles can take many seconds. Routes and markers don't need the basemap.
      map.once('style.load', () => {
        styled = true;
        addLayers(map);
        overlayRef.current = new SearchOverlay(map);
        setReady(true);
        handlers.current.onStatus?.({ state: 'ready', fallback });
      });
      map.on('error', (e) => {
        // Missing tiles are retried by the map; only report a failure before the style loaded.
        if (!styled) handlers.current.onStatus?.({ state: 'error', message: e.error?.message });
      });
      map.on('click', (e) => handlers.current.onMapClick?.({ lat: e.lngLat.lat, lng: e.lngLat.lng }));
    });
    const markers = markersRef.current;
    return () => {
      cancelled = true;
      overlayRef.current?.destroy();
      markers.forEach((m) => m.remove());
      markers.clear();
      map?.remove();
      mapRef.current = null;
    };
    // The map is created once; later prop changes are applied by the effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Routing area outline and the dimmed outside.
  useEffect(() => {
    if (!ready || !city) return;
    mapRef.current.getSource('rw-area').setData(areaMask(city.bounds));
  }, [ready, city]);

  // Road graph overlay.
  useEffect(() => {
    if (!ready) return;
    const map = mapRef.current;
    map.getSource('rw-network').setData(network ? networkFeatures(network) : EMPTY);
    if (network) overlayRef.current.setNodes(network.nodes);
  }, [ready, network]);

  useEffect(() => {
    if (!ready) return;
    const visibility = showNetwork ? 'visible' : 'none';
    for (const id of ['rw-network-twoway', 'rw-network-oneway', 'rw-oneway-arrows']) mapRef.current.setLayoutProperty(id, 'visibility', visibility);
  }, [ready, showNetwork]);

  useEffect(() => {
    if (!ready) return;
    mapRef.current.getSource('rw-routes').setData({ type: 'FeatureCollection', features: routes.map((r) => line(r.coords, { kind: r.kind })) });
  }, [ready, routes]);

  useEffect(() => {
    if (!ready) return;
    overlayRef.current.update(search);
  }, [ready, search]);

  // Stop markers, keyed by stop so a marker follows its stop when the list is reordered.
  useEffect(() => {
    if (!ready) return;
    const map = mapRef.current;
    const markers = markersRef.current;
    const live = new Set();
    stops.forEach((stop) => {
      live.add(stop.key);
      let marker = markers.get(stop.key);
      if (!marker) {
        const el = markerElement();
        marker = new maplibregl.Marker({ element: el, draggable: true }).setLngLat([stop.lng, stop.lat]).addTo(map);
        el.addEventListener('click', (e) => e.stopPropagation());
        marker.on('dragend', () => {
          const { lat, lng } = marker.getLngLat();
          handlers.current.onStopDrag?.(marker._rwKey, { lat, lng });
        });
        markers.set(stop.key, marker);
      }
      marker._rwKey = stop.key;
      marker.setLngLat([stop.lng, stop.lat]);
      const el = marker.getElement();
      el.dataset.kind = stop.kind;
      el.textContent = stop.glyph;
      el.setAttribute('aria-label', `${stop.kind === 'start' ? 'Start' : stop.kind === 'end' ? 'Destination' : `Stop ${stop.glyph}`}: ${stop.label}. Drag to move.`);
      el.title = stop.label;
    });
    for (const [key, marker] of markers) {
      if (!live.has(key)) {
        marker.remove();
        markers.delete(key);
      }
    }
  }, [ready, stops]);

  // Fit the view when asked (new city, new route).
  const fitKey = fit?.key;
  useEffect(() => {
    if (!ready || !fit || fit.coords.length === 0) return;
    const bounds = new maplibregl.LngLatBounds();
    fit.coords.forEach(([lat, lng]) => bounds.extend([lng, lat]));
    mapRef.current.fitBounds(bounds, { padding: { top: 64, right: 64, bottom: 64 + (padding?.bottom || 0), left: 64 + (padding?.left || 0) }, maxZoom: 16.5, duration: 700 });
    // Only a new key triggers a fit; padding changes alone should not move the map.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, fitKey]);

  return <div ref={containerRef} className="rw-map" role="application" aria-label="Map. Click to add a stop." />;
}
