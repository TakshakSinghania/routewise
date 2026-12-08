import { describe, expect, test } from 'vitest';
import { addPoint, applyOrder, decodeState, encodeState, initialStops, isFilled, keepInside, makeStop, MAX_STOPS, moveStop, removeStop, swapEnds } from './stops';

const p = (label, lat = 40.71, lng = -74.0) => makeStop({ label, lat, lng });
const labels = (stops) => stops.map((s) => s.label || '·');

describe('stop list', () => {
  test('points fill the empty start and destination first', () => {
    let stops = initialStops();
    stops = addPoint(stops, p('A'), false);
    stops = addPoint(stops, p('B'), false);
    expect(labels(stops)).toEqual(['A', 'B']);
  });

  test('further points go before the destination, or at the end of a round trip', () => {
    const stops = [p('A'), p('B')];
    expect(labels(addPoint(stops, p('C'), false))).toEqual(['A', 'C', 'B']);
    expect(labels(addPoint(stops, p('C'), true))).toEqual(['A', 'B', 'C']);
  });

  test('a full list refuses new points', () => {
    const full = Array.from({ length: MAX_STOPS }, (_, i) => p(String(i)));
    expect(addPoint(full, p('x'), false)).toBeNull();
  });

  test('removing keeps at least two slots', () => {
    const stops = removeStop([p('A'), p('B')], 0);
    expect(stops).toHaveLength(2);
    expect(isFilled(stops[1])).toBe(false);
  });

  test('move, swap and apply an optimised order', () => {
    const stops = [p('A'), p('B'), p('C'), p('D')];
    expect(labels(moveStop(stops, 1, 1))).toEqual(['A', 'C', 'B', 'D']);
    expect(labels(moveStop(stops, 0, -1))).toEqual(['A', 'B', 'C', 'D']);
    expect(labels(swapEnds(stops))).toEqual(['D', 'B', 'C', 'A']);
    expect(labels(applyOrder(stops, [0, 2, 1, 3]))).toEqual(['A', 'C', 'B', 'D']);
  });
});

describe('shareable links', () => {
  test('round-trip through the URL', () => {
    const state = { cityId: 'london', stops: [p('Covent Garden, WC2', 51.5117, -0.1227), p('Pin', 51.50345678, -0.11)], roundTrip: true, algorithm: 'astar' };
    const decoded = decodeState(encodeState(state));
    expect(decoded).toMatchObject({ cityId: 'london', roundTrip: true, algorithm: 'astar' });
    expect(decoded.stops.map((s) => [s.label, s.lat, s.lng])).toEqual([['Covent Garden, WC2', 51.5117, -0.1227], ['Pin', 51.50346, -0.11]]);
  });

  test('invalid coordinates are dropped, never trusted', () => {
    const decoded = decodeState('?city=paris&s=91,2,North;48.85,2.35,Ok;abc,def,Bad;48.85,,Half&alg=evil');
    expect(decoded.stops.filter(isFilled).map((s) => s.label)).toEqual(['Ok']);
    expect(decoded.stops).toHaveLength(2);
    expect(decoded.algorithm).toBe('dijkstra');
  });

  test('more stops than allowed, empty parts and junk params are ignored', () => {
    const many = Array.from({ length: MAX_STOPS + 3 }, (_, i) => `48.85,2.3${i % 10},S${i}`).join(';');
    const decoded = decodeState(`?city=paris&s=${encodeURIComponent(`;;${many}`)}&rt=yes`);
    expect(decoded.stops).toHaveLength(MAX_STOPS);
    expect(decoded.stops[0].label).toBe('S0');
    expect(decoded.roundTrip).toBe(false);
    expect(decodeState('').stops.filter(isFilled)).toHaveLength(0);
    expect(decodeState('?s=Infinity,1,X;1e999,1,Y;NaN,1,Z').stops.filter(isFilled)).toHaveLength(0);
  });

  test('stops outside the routing area are dropped, keeping a start and destination', () => {
    const paris = [[48.846, 2.342], [48.866, 2.362]];
    const { stops, dropped } = keepInside(decodeState('?city=paris&s=1,2,Ocean;48.85,2.35,Inside;51.5,-0.12,London').stops, paris);
    expect(dropped).toBe(2);
    expect(stops.map((s) => s.label || '·')).toEqual(['Inside', '·']);
    expect(keepInside([p('Edge', 48.846, 2.362), p('In', 48.85, 2.35)], paris).dropped).toBe(0); // bounds are inclusive
    const untouched = decodeState('?s=48.85,2.35,A;48.86,2.36,B').stops;
    expect(keepInside(untouched, paris)).toEqual({ stops: untouched, dropped: 0 });
  });
});
