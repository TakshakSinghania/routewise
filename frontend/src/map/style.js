// Basemap: the standard OpenStreetMap raster tiles, whose usage policy allows light interactive use
// with attribution: https://operations.osmfoundation.org/policies/tiles/
// Not OpenFreeMap's vector tiles: dense city ones are 0.3-0.7 MB each and often never arrived.
const OSM_RASTER = {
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
    { id: 'osm', type: 'raster', source: 'osm', paint: { 'raster-saturation': -0.8, 'raster-brightness-min': 0.4 } },
  ],
};

// Resolves to { style, fallback }: the OpenStreetMap tiles, or VITE_MAP_STYLE_URL's style if set and reachable.
export async function loadBasemapStyle() {
  const url = import.meta.env.VITE_MAP_STYLE_URL;
  if (!url) return { style: OSM_RASTER, fallback: false };
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error(String(response.status));
    return { style: await response.json(), fallback: false };
  } catch {
    return { style: OSM_RASTER, fallback: true };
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
