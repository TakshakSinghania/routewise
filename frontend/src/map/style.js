// Basemap: OpenFreeMap's "Positron" vector style (free, no API key, OpenStreetMap data:
// https://openfreemap.org). If it cannot be loaded, fall back to the standard OpenStreetMap
// raster tiles, whose usage policy allows light interactive use with attribution:
// https://operations.osmfoundation.org/policies/tiles/
export const VECTOR_STYLE_URL = import.meta.env.VITE_MAP_STYLE_URL || 'https://tiles.openfreemap.org/styles/positron';

export const RASTER_FALLBACK = {
  version: 8,
  sources: {
    osm: {
      type: 'raster',
      tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
      tileSize: 256,
      maxzoom: 19,
      attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    },
  },
  layers: [
    { id: 'osm', type: 'raster', source: 'osm', paint: { 'raster-saturation': -0.85, 'raster-contrast': -0.1, 'raster-brightness-min': 0.08 } },
  ],
};

// Resolves to { style, fallback }: the vector style when reachable, else the raster one.
export async function loadBasemapStyle() {
  try {
    const response = await fetch(VECTOR_STYLE_URL, { signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error(String(response.status));
    return { style: await response.json(), fallback: false };
  } catch {
    return { style: RASTER_FALLBACK, fallback: true };
  }
}

// Route and overlay colours, shared by the map and the panels.
export const COLORS = {
  route: '#1f4fd8',
  optimized: '#0f8a7e',
  muted: '#8b9099',
  dijkstra: '#6d3fd9',
  astar: '#d9480f',
  oneway: '#c2410c',
  network: '#6b7079',
};
