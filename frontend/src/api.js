// Thin fetch wrapper for the RouteWise API. Every failure becomes an ApiError with a message
// fit to show the user; aborted requests (superseded by a newer one) reject with AbortError.
export const API_URL = (import.meta.env.VITE_API_URL || '/api').replace(/\/$/, '');
const TIMEOUT_MS = 20000;

export class ApiError extends Error {
  constructor(message, status, body) {
    super(message);
    this.status = status;
    this.body = body;
  }
}

async function request(path, { body, signal, method = body ? 'POST' : 'GET' } = {}) {
  const timeout = AbortSignal.timeout(TIMEOUT_MS);
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
  let response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      signal: combined,
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    if (timeout.aborted) throw new ApiError('The RouteWise server took too long to answer.', 0);
    throw new ApiError('Cannot reach the RouteWise server. Is the backend running?', 0);
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const message = data?.error
      || (response.status === 429 ? 'Too many requests. Wait a moment and try again.' : `The server answered with an error (${response.status}).`);
    throw new ApiError(message, response.status, data);
  }
  if (data === null) throw new ApiError('The server sent an unreadable answer.', response.status);
  return data;
}

const point = ({ lat, lng }) => ({ lat, lng });

export const api = {
  cities: () => request('/cities'),
  network: (cityId, signal) => request(`/cities/${encodeURIComponent(cityId)}/network`, { signal }),
  snap: (cityId, latlng) => request('/snap', { body: { cityId, ...point(latlng) } }),
  route: (cityId, stops, roundTrip, signal) => request('/route', { body: { cityId, stops: stops.map(point), roundTrip }, signal }),
  optimize: (cityId, stops, roundTrip, signal) => request('/optimize', { body: { cityId, stops: stops.map(point), roundTrip }, signal }),
  geocode: (cityId, q, signal) => request(`/geocode?${new URLSearchParams({ cityId, q })}`, { signal }),
};
