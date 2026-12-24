// Thin fetch wrapper for the RouteWise API. Every failure becomes an ApiError with a message
// fit to show the user; aborted requests (superseded by a newer one) reject with AbortError.
export const API_URL = (import.meta.env.VITE_API_URL || '/api').replace(/\/$/, '');
const TIMEOUT_MS = 20000;
const WAKE_MS = 150000;
const WAKE_TIMEOUT_MS = 60000;
const RETRY_MS = 20000;

export class ApiError extends Error {
  constructor(message, status, body) {
    super(message);
    this.status = status;
    this.body = body;
  }
}

async function request(path, { body, signal, method = body ? 'POST' : 'GET', timeoutMs = TIMEOUT_MS } = {}) {
  const timeout = AbortSignal.timeout(timeoutMs);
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

// The hosted backend sleeps when idle, and Render then either holds the first request until it wakes
// (over 20 s) or refuses it with a 429 without CORS headers, which fetch reports as a network error
// (status 0). Retries are far apart because Render blocks rapid ones and the server never wakes.
async function untilAwake(path) {
  const deadline = Date.now() + WAKE_MS;
  for (;;) {
    try {
      return await request(path, { timeoutMs: WAKE_TIMEOUT_MS });
    } catch (error) {
      const waking = error.status === 0 || error.status === 429 || error.status >= 500;
      if (!waking || Date.now() + RETRY_MS > deadline) throw error;
      await new Promise((resolve) => { setTimeout(resolve, RETRY_MS); });
    }
  }
}

const point = ({ lat, lng }) => ({ lat, lng });

export const api = {
  cities: () => untilAwake('/cities'),
  network: (cityId, signal) => request(`/cities/${encodeURIComponent(cityId)}/network`, { signal }),
  snap: (cityId, latlng) => request('/snap', { body: { cityId, ...point(latlng) } }),
  route: (cityId, stops, roundTrip, signal) => request('/route', { body: { cityId, stops: stops.map(point), roundTrip }, signal }),
  optimize: (cityId, stops, roundTrip, signal) => request('/optimize', { body: { cityId, stops: stops.map(point), roundTrip }, signal }),
  geocode: (cityId, q, signal) => request(`/geocode?${new URLSearchParams({ cityId, q })}`, { signal }),
};
