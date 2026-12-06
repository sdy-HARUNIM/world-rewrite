import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import territories from '../data/world/territories.json';
import { validateInitialGeometry, validateWorld, type MapUnit, type WorldData } from './validation';

const data: unknown = JSON.parse(readFileSync(new URL('../data/map/world.geojson', import.meta.url), 'utf8'));
validateWorld(data);
const expected = new Set(territories.map(territory => territory.geometryId));
const unexpected: MapUnit = { ...data.features[0]!, id: 'ne-777', properties: { ...data.features[0]!.properties, NE_ID: 777 } };

function check(features: MapUnit[]) {
  const map: WorldData = { type: 'FeatureCollection', features };
  validateWorld(map);
  validateInitialGeometry(map, expected);
}

describe('initial atlas geometry', () => {
  it('accepts the pinned 265 features in any order', () => {
    expect(data.features).toHaveLength(265);
    expect(() => check(data.features)).not.toThrow();
    expect(() => check([...data.features].reverse())).not.toThrow();
  });

  it('rejects missing, unknown, duplicate and substituted features with their IDs', () => {
    const [first, ...rest] = data.features;
    expect(() => check(rest)).toThrow('Missing: ' + first!.id);
    expect(() => check([...data.features, unexpected])).toThrow('Unexpected: ne-777');
    expect(() => check([...data.features, first!])).toThrow('Duplicate map unit: ' + first!.id);
    expect(() => check([...rest, unexpected])).toThrow('Missing: ' + first!.id + '. Unexpected: ne-777');
  });
});

describe('loading and retry cache', () => {
  beforeEach(() => { vi.resetModules(); });
  afterEach(() => { vi.unstubAllGlobals(); vi.doUnmock('./projection'); });

  it.each([
    ['network', () => Promise.reject(new Error('offline')), 'offline'],
    ['HTTP', () => Promise.resolve(new Response('', { status: 404 })), 'HTTP 404'],
    ['JSON', () => Promise.resolve(new Response('{')), 'JSON'],
    ['shape', () => Promise.resolve(Response.json({})), 'FeatureCollection'],
    ['IDs', () => Promise.resolve(Response.json({ ...data, features: data.features.slice(1) })), 'Missing:'],
  ])('clears a %s failure and shares one successful retry', async (_label, fail, message) => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockImplementationOnce(fail)
      .mockImplementationOnce(async () => Response.json(data));
    vi.stubGlobal('fetch', fetch);
    const { loadWorld } = await import('./loadWorld');
    await expect(loadWorld()).rejects.toThrow(message);
    const timing = vi.fn();
    const first = loadWorld(timing, true);
    const second = loadWorld(undefined, true);
    const paths = await first;
    expect(await second).toBe(paths);
    expect(paths).toHaveLength(265);
    expect(timing).toHaveBeenCalledWith(expect.objectContaining({ source: 'fetch', succeeded: true }));
    expect(await loadWorld(timing)).toBe(paths);
    expect(timing).toHaveBeenLastCalledWith({ source: 'cache', fetchMs: null, prepareMs: null, succeeded: true });
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch.mock.calls[1]).toEqual([expect.any(String), { cache: 'reload' }]);
  });

  it('evicts a failed path preparation before the next attempt', async () => {
    const projectUnit = vi.fn().mockImplementationOnce(() => { throw new Error('bad SVG path'); })
      .mockImplementation(unit => ({ id: unit.id, d: 'M0,0Z' }));
    vi.doMock('./projection', () => ({ projectUnit }));
    vi.stubGlobal('fetch', vi.fn(async () => Response.json(data)));
    const { loadWorld } = await import('./loadWorld');
    await expect(loadWorld()).rejects.toThrow('bad SVG path');
    await expect(loadWorld()).resolves.toHaveLength(265);
  });
});
