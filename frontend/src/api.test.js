import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { api } from './api';

const reply = (status, body) => ({ ok: status < 400, status, json: async () => body });

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

test('loading the cities waits for a sleeping server to wake', async () => {
  const fetch = vi.fn()
    .mockRejectedValueOnce(new TypeError('Load failed')) // a 429 without CORS headers looks like this
    .mockResolvedValueOnce(reply(503, null))
    .mockResolvedValueOnce(reply(200, { cities: [] }));
  vi.stubGlobal('fetch', fetch);
  const result = api.cities();
  await vi.runAllTimersAsync();
  expect(await result).toEqual({ cities: [] });
  expect(fetch).toHaveBeenCalledTimes(3);
});

test('gives up on a server that never wakes, and at once on a real error', async () => {
  const failing = vi.fn().mockRejectedValue(new TypeError('Load failed'));
  vi.stubGlobal('fetch', failing);
  const down = expect(api.cities()).rejects.toThrow('Cannot reach the RouteWise server');
  await vi.runAllTimersAsync();
  await down;
  expect(failing).toHaveBeenCalledTimes(8); // every 20 s: rapid retries get blocked by the host

  const forbidden = vi.fn().mockResolvedValue(reply(403, { error: 'Origin not allowed' }));
  vi.stubGlobal('fetch', forbidden);
  await expect(api.cities()).rejects.toThrow('Origin not allowed');
  expect(forbidden).toHaveBeenCalledTimes(1);
});
