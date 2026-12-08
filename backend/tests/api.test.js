const request = require('supertest');
const app = require('../index');
const geocoder = require('../services/geocoder');
const { cityGraphs } = require('../services/cityGraphs');
const { haversine } = require('../dsa/geo');

// Points inside the Lower Manhattan routing area.
const A = { lat: 40.71463, lng: -74.00851 };
const B = { lat: 40.71052, lng: -74.00163 };
const C = { lat: 40.71641, lng: -73.99983 };
const D = { lat: 40.70921, lng: -74.00692 };
const PARIS = { lat: 48.8566, lng: 2.3522 };
const post = (path, body) => request(app).post(`/api${path}`).send(body);

const expectJsonError = (res, status) => {
  expect(res.status).toBe(status);
  expect(res.headers['content-type']).toMatch(/application\/json/);
  expect(typeof res.body.error).toBe('string');
};

// These tests send far more requests than a person would. The rate limiters read Date.now, so
// each call moves the clock 10 s forward and every bucket has refilled (rateLimiter.test.js
// covers the limits themselves).
let now = Date.now(); // only ever moves forward, across tests too
beforeEach(() => {
  jest.spyOn(Date, 'now').mockImplementation(() => (now += 10000));
});
afterEach(() => jest.restoreAllMocks());

describe('GET /api/cities', () => {
  test('lists every bundled city with its area and graph size', async () => {
    const res = await request(app).get('/api/cities');
    expect(res.status).toBe(200);
    expect(res.body.cities.map(c => c.id).sort()).toEqual(Object.keys(cityGraphs).sort());
    const ny = res.body.cities.find(c => c.id === 'new_york');
    expect(ny).toMatchObject({ name: 'New York', area: 'Lower Manhattan', nodes: cityGraphs.new_york.graph.size });
    expect(ny.bounds).toHaveLength(2);
  });
});

describe('GET /api/cities/:id/network', () => {
  test('nodes in index order and each road segment once', async () => {
    const res = await request(app).get('/api/cities/london/network');
    expect(res.status).toBe(200);
    const { graph } = cityGraphs.london;
    expect(res.body.nodes).toHaveLength(graph.size * 2);
    const first = graph.getNode(graph.ids[0]);
    expect(res.body.nodes[0]).toBeCloseTo(first.y, 6);
    expect(res.body.nodes[1]).toBeCloseTo(first.x, 6);
    expect(res.body.segments.length % 3).toBe(0);
    for (let i = 0; i < res.body.segments.length; i += 3) {
      const [a, b, oneway] = res.body.segments.slice(i, i + 3);
      const edgesAB = graph.getNeighbors(graph.ids[a]).some(e => e.node === graph.ids[b]);
      const edgesBA = graph.getNeighbors(graph.ids[b]).some(e => e.node === graph.ids[a]);
      expect(edgesAB).toBe(true);
      expect(oneway).toBe(edgesBA ? 0 : 1);
    }
    expect(res.headers['cache-control']).toMatch(/max-age/);
  });

  test.each(['atlantis', 'constructor'])('404 for %s', async (id) => {
    expectJsonError(await request(app).get(`/api/cities/${id}/network`), 404);
  });
});

describe('POST /api/snap', () => {
  test('moves a point onto the nearest road node, nearby', async () => {
    const res = await post('/snap', { ...A, cityId: 'new_york' });
    expect(res.status).toBe(200);
    expect(haversine(A.lat, A.lng, res.body.lat, res.body.lng)).toBeCloseTo(res.body.snapDistance, 3);
    expect(res.body.snapDistance).toBeLessThan(100);
  });

  test('no cityId means New York', async () => {
    expect((await post('/snap', A)).status).toBe(200);
  });

  test.each([
    ['strings', { lat: '40.71', lng: '-74.0' }],
    ['latitude out of range', { lat: 91, lng: 0 }],
    ['longitude out of range', { lat: 0, lng: 181 }],
    ['missing', {}],
    ['null', { lat: null, lng: null }],
  ])('rejects %s', async (_, point) => {
    expectJsonError(await post('/snap', { ...point, cityId: 'new_york' }), 400);
  });

  test('rejects a point far from the routing area', async () => {
    const res = await post('/snap', { ...PARIS, cityId: 'new_york' });
    expectJsonError(res, 400);
    expect(res.body.error).toMatch(/outside the routing area \(Lower Manhattan\)/);
  });

  test.each(['atlantis', 'constructor', '__proto__', 42])('rejects cityId %p', async (cityId) => {
    expectJsonError(await post('/snap', { ...A, cityId }), 400);
  });

  test('cities are independent per request', async () => {
    expect((await post('/snap', { ...A, cityId: 'london' })).status).toBe(400);
    expect((await post('/snap', { ...A, cityId: 'new_york' })).status).toBe(200);
  });
});

describe('POST /api/route', () => {
  test('one leg per pair of stops, solved by both algorithms with the same distance', async () => {
    const res = await post('/route', { stops: [A, B, C], cityId: 'new_york' });
    expect(res.status).toBe(200);
    expect(res.body.legs.map(l => [l.from, l.to])).toEqual([[0, 1], [1, 2]]);
    for (const leg of res.body.legs) {
      expect(leg.astar.distance).toBeCloseTo(leg.dijkstra.distance, 6);
      expect(leg.distance).toBe(leg.dijkstra.distance);
      expect(leg.astar.nodesVisited).toBeLessThanOrEqual(leg.dijkstra.nodesVisited);
      for (const run of [leg.dijkstra, leg.astar]) {
        expect(run.timeMs).toBeGreaterThan(0);
        expect(run.trace.order).toHaveLength(run.nodesVisited);
        expect(run.path[0]).toEqual([res.body.stops[leg.from].lat, res.body.stops[leg.from].lng]);
        expect(run.path.at(-1)).toEqual([res.body.stops[leg.to].lat, res.body.stops[leg.to].lng]);
        // Reported distance >= the straight-line length of the drawn path's points.
        const drawn = run.path.slice(1).reduce((sum, p, i) => sum + haversine(run.path[i][0], run.path[i][1], p[0], p[1]), 0);
        expect(run.distance).toBeCloseTo(drawn, 0);
      }
    }
    expect(res.body.distance).toBeCloseTo(res.body.legs.reduce((s, l) => s + l.distance, 0), 6);
  });

  test('roundTrip adds the leg back to the first stop', async () => {
    const res = await post('/route', { stops: [A, B], roundTrip: true, cityId: 'new_york' });
    expect(res.status).toBe(200);
    expect(res.body.legs.map(l => [l.from, l.to])).toEqual([[0, 1], [1, 0]]);
  });

  test.each([
    ['one stop', { stops: [A] }],
    ['11 stops', { stops: Array(11).fill(A) }],
    ['not an array', { stops: 'A,B' }],
    ['a bad stop', { stops: [A, { lat: 'x', lng: 1 }] }],
    ['roundTrip as a string', { stops: [A, B], roundTrip: 'false' }],
  ])('400 for %s', async (_, body) => {
    expectJsonError(await post('/route', { ...body, cityId: 'new_york' }), 400);
  });

  test('names the stop that is outside the area', async () => {
    const res = await post('/route', { stops: [A, PARIS], cityId: 'new_york' });
    expectJsonError(res, 400);
    expect(res.body).toMatchObject({ stop: 1 });
    expect(res.body.error).toMatch(/^Stop 2/);
  });

  test('a request without a JSON body is a 400, not a crash', async () => {
    expectJsonError(await request(app).post('/api/route'), 400);
  });

  test('malformed JSON is a JSON 400', async () => {
    expectJsonError(await request(app).post('/api/route').set('Content-Type', 'application/json').send('{"stops": ['), 400);
  });
});

describe('POST /api/optimize', () => {
  test('reports given order, Nearest Neighbor, 2-opt and the exact optimum on the same distances', async () => {
    const res = await post('/optimize', { stops: [A, B, C, D], roundTrip: true, cityId: 'new_york' });
    expect(res.status).toBe(200);
    const { original, nearestNeighbor, optimized, exact } = res.body;
    expect(original.order).toEqual([0, 1, 2, 3]);
    expect(optimized.distance).toBeLessThanOrEqual(nearestNeighbor.distance + 1e-9);
    expect(optimized.distance).toBeGreaterThanOrEqual(exact.distance - 1e-9);
    expect(optimized.steps[0].order).toEqual(nearestNeighbor.order);
    expect(res.body.legs.reduce((s, l) => s + l.distance, 0)).toBeCloseTo(optimized.distance, 6);
    expect(res.body.path[0]).toEqual(res.body.path.at(-1));
  });

  test('open route keeps the destination last', async () => {
    const res = await post('/optimize', { stops: [A, C, B, D], cityId: 'new_york' });
    expect(res.status).toBe(200);
    expect(res.body.optimized.order[0]).toBe(0);
    expect(res.body.optimized.order.at(-1)).toBe(3);
  });

  test('no exact optimum for more than 8 movable stops', async () => {
    const stops = Array.from({ length: 11 }, (_, i) => ({ lat: 40.707 + (i % 4) * 0.004, lng: -74.012 + Math.floor(i / 4) * 0.005 }));
    const res = await post('/optimize', { stops, roundTrip: true, cityId: 'new_york' });
    expect(res.status).toBe(200);
    expect(res.body.exact).toBeNull();
  });

  test.each([
    ['2 stops', { stops: [A, B], roundTrip: true }],
    ['3 stops with a fixed destination (nothing to reorder)', { stops: [A, B, C] }],
    ['26 stops', { stops: Array(26).fill(A) }],
  ])('400 for %s', async (_, body) => {
    expectJsonError(await post('/optimize', { ...body, cityId: 'new_york' }), 400);
  });
});

describe('GET /api/geocode', () => {
  const photon = (features) => ({ ok: true, status: 200, json: async () => ({ features }) });
  const feature = (name, lat, lng, extra = {}) => ({ geometry: { coordinates: [lng, lat] }, properties: { name, osm_type: 'N', osm_id: Math.round(lat * 1e6), ...extra } });

  beforeEach(() => geocoder._cache.clear());

  test('returns places inside the routing area only, bounded to the city', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValue(photon([
      feature('City Hall Park', 40.7127, -74.0059, { street: 'Broadway', city: 'New York' }),
      feature('Central Park', 40.7829, -73.9654),
    ]));
    const res = await request(app).get('/api/geocode').query({ q: 'park', cityId: 'new_york' });
    expect(res.status).toBe(200);
    expect(res.body.results).toEqual([expect.objectContaining({ name: 'City Hall Park', detail: 'Broadway, New York', lat: 40.7127, lng: -74.0059 })]);
    const url = new URL(fetchSpy.mock.calls[0][0]);
    expect(url.searchParams.get('q')).toBe('park');
    expect(url.searchParams.get('bbox')).toBe('-74.015,40.705,-73.995,40.725');
  });

  test('answers repeated searches from the cache', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValue(photon([feature('Pier 17', 40.7058, -74.0019)]));
    await request(app).get('/api/geocode').query({ q: 'pier', cityId: 'new_york' });
    await request(app).get('/api/geocode').query({ q: 'PIER', cityId: 'new_york' });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  test('an unavailable provider is a 502 with a message, never empty results', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue({ ok: false, status: 503, json: async () => ({}) });
    const res = await request(app).get('/api/geocode').query({ q: 'museum', cityId: 'new_york' });
    expectJsonError(res, 502);
    expect(res.body.error).toMatch(/unavailable/);
  });

  test('a network failure is a 502; a timeout is a 504', async () => {
    jest.spyOn(global, 'fetch').mockRejectedValueOnce(new TypeError('fetch failed'));
    expectJsonError(await request(app).get('/api/geocode').query({ q: 'bridge', cityId: 'new_york' }), 502);
    jest.spyOn(global, 'fetch').mockRejectedValueOnce(Object.assign(new Error('timed out'), { name: 'TimeoutError' }));
    expectJsonError(await request(app).get('/api/geocode').query({ q: 'tower', cityId: 'new_york' }), 504);
  });

  test.each([
    ['too short', { q: 'a', cityId: 'new_york' }],
    ['too long', { q: 'x'.repeat(101), cityId: 'new_york' }],
    ['unknown city', { q: 'park', cityId: 'atlantis' }],
  ])('400 when %s', async (_, query) => {
    const fetchSpy = jest.spyOn(global, 'fetch');
    expectJsonError(await request(app).get('/api/geocode').query(query), 400);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

test('GET /health', async () => {
  const res = await request(app).get('/health');
  expect(res.body).toEqual({ status: 'ok' });
});
