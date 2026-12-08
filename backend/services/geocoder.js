/**
 * Place search for the stop inputs, proxied to Photon (OpenStreetMap-based geocoder by komoot,
 * built for search-as-you-type: https://photon.komoot.io). Results are limited to the city's
 * routing area. Answers are cached, upstream calls time out, and failures surface as errors
 * the API reports to the user (never as empty results).
 *
 * GEOCODER_URL can point at a self-hosted Photon for heavier traffic than the public instance's
 * fair-use limits allow.
 */
const GEOCODER_URL = process.env.GEOCODER_URL || 'https://photon.komoot.io/api/';
const TIMEOUT_MS = 6000;
const CACHE_LIMIT = 500;
const CACHE_TTL_MS = 60 * 60 * 1000;
const USER_AGENT = 'RouteWise/2.0';

const cache = new Map(); // key -> { at, results }, oldest first

class GeocoderError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
    this.expose = true;
  }
}

function describe(props) {
  const parts = [props.street && [props.housenumber, props.street].filter(Boolean).join(' '), props.district, props.locality, props.city];
  const detail = [...new Set(parts.filter(Boolean))].filter(part => part !== props.name).join(', ');
  return detail || null;
}

function toResult(feature) {
  const [lng, lat] = feature.geometry.coordinates;
  const props = feature.properties || {};
  const name = props.name || [props.housenumber, props.street].filter(Boolean).join(' ');
  if (!name || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return {
    id: `${props.osm_type || ''}${props.osm_id || `${lat},${lng}`}`,
    name,
    detail: describe(props),
    kind: props.osm_value || props.type || null,
    lat,
    lng,
  };
}

const inside = (bounds, { lat, lng }) => lat >= bounds[0][0] && lat <= bounds[1][0] && lng >= bounds[0][1] && lng <= bounds[1][1];

async function searchPlaces(city, query, { fetchImpl = fetch } = {}) {
  const key = `${city.id}|${query.toLowerCase()}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.results;

  const [[minLat, minLng], [maxLat, maxLng]] = city.bounds;
  const url = new URL(GEOCODER_URL);
  url.searchParams.set('q', query);
  url.searchParams.set('limit', '10');
  url.searchParams.set('lang', 'en');
  url.searchParams.set('bbox', [minLng, minLat, maxLng, maxLat].join(','));
  url.searchParams.set('lat', String(city.center[0]));
  url.searchParams.set('lon', String(city.center[1]));

  let response;
  try {
    response = await fetchImpl(url, { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (error) {
    if (error.name === 'TimeoutError') throw new GeocoderError('Location search timed out. Try again.', 504);
    throw new GeocoderError('Location search is unavailable right now.', 502);
  }
  if (!response.ok) throw new GeocoderError(`Location search is unavailable right now (provider returned ${response.status}).`, 502);

  let body;
  try {
    body = await response.json();
  } catch {
    throw new GeocoderError('Location search returned an unreadable answer.', 502);
  }
  const seen = new Set();
  const results = (Array.isArray(body?.features) ? body.features : [])
    .map(toResult)
    .filter(result => result && inside(city.bounds, result))
    .filter(result => !seen.has(result.id) && seen.add(result.id))
    .slice(0, 6);

  cache.delete(key);
  cache.set(key, { at: Date.now(), results });
  if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value);
  return results;
}

module.exports = { searchPlaces, GeocoderError, _cache: cache };
