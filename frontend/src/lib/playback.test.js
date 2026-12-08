import { describe, expect, test } from 'vitest';
import { buildTimeline, discoveredCount, frontierAt, frameAt } from './playback';

// Graph: 0 -> 1 -> 2 and 0 -> 3. Leg one searches 0..2, leg two 2..0 (reverse) on 4 nodes.
const leg = (order, parents, discovered) => ({ dijkstra: { trace: { order, parents, discovered }, path: [] } });
const legs = [
  leg([0, 1, 3, 2], [-1, 0, 0, 1], [0, 0, 1, 1, 3, 1, 2, 2]),
  leg([2, 1], [-1, 2], [2, 0, 1, 1]),
];

describe('playback timeline', () => {
  const timeline = buildTimeline(legs, 'dijkstra', 4);

  test('legs follow each other on one timeline', () => {
    expect(timeline.total).toBe(6);
    expect(timeline.parts.map((p) => p.start)).toEqual([0, 4]);
    expect(Array.from(timeline.parts[0].settledAt)).toEqual([0, 1, 3, 2]);
  });

  test('discoveredCount uses the step at which a node became visible', () => {
    const { discovered } = timeline.parts[0];
    expect(discoveredCount(discovered, 0)).toBe(1);
    expect(discoveredCount(discovered, 1)).toBe(3);
    expect(discoveredCount(discovered, 4)).toBe(4);
  });

  test('frontier = discovered and not settled yet', () => {
    const part = timeline.parts[0];
    expect(frontierAt(part, 0)).toEqual([0]);
    expect(frontierAt(part, 1)).toEqual([1, 3]);
    expect(frontierAt(part, 2)).toEqual([3, 2]);
    expect(frontierAt(part, 4)).toEqual([]);
  });

  test('frameAt reports the active leg, finished legs and counters', () => {
    expect(frameAt(timeline, 0)).toMatchObject({ active: 0, steps: [0, 0], done: false, legsDone: 0 });
    expect(frameAt(timeline, 4)).toMatchObject({ active: 1, steps: [4, 0], legsDone: 1, frontier: [2] });
    expect(frameAt(timeline, 5.7)).toMatchObject({ t: 5, steps: [4, 1] });
    expect(frameAt(timeline, 99)).toMatchObject({ t: 6, active: 1, done: true, legsDone: 2, frontier: [] });
    expect(frameAt(timeline, -3).t).toBe(0);
  });
});
