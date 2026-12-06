import mapUrl from '../data/map/world.geojson?url';
import territories from '../data/world/territories.json';
import { projectUnit, type ProjectedUnit } from './projection';
import { validateInitialGeometry, validateWorld } from './validation';

export interface LoadTiming {
  source: 'fetch' | 'cache';
  fetchMs: number | null;
  prepareMs: number | null;
  succeeded: boolean;
}

interface MapRequest {
  promise: Promise<ProjectedUnit[]>;
  ready: boolean;
  timing?: LoadTiming;
}

const geometryIds = new Set(territories.map(territory => territory.geometryId));
let cached: MapRequest | undefined;

async function readWorld(timing: LoadTiming | undefined, retry: boolean) {
  const start = timing ? performance.now() : 0;
  const response = await (retry ? fetch(mapUrl, { cache: 'reload' }) : fetch(mapUrl));
  if (!response.ok) throw new Error(`Map request failed (HTTP ${response.status})`);
  const data: unknown = await response.json();
  const prepared = timing ? performance.now() : 0;
  if (timing) timing.fetchMs = prepared - start;
  validateWorld(data);
  validateInitialGeometry(data, geometryIds);
  const units = data.features.map(projectUnit);
  if (timing) timing.prepareMs = performance.now() - prepared;
  return units;
}

// Share work in flight and retain successful paths. A failed read can be retried.
export function loadWorld(onTiming?: (timing: LoadTiming) => void, retry = false) {
  if (!cached) {
    const timing: LoadTiming | undefined = onTiming && {
      source: 'fetch', fetchMs: null, prepareMs: null, succeeded: false,
    };
    const request: MapRequest = {
      ready: false,
      timing,
      promise: readWorld(timing, retry).then(units => {
        request.ready = true;
        if (timing) timing.succeeded = true;
        return units;
      }).catch((error: unknown) => {
        cached = undefined;
        throw error;
      }),
    };
    cached = request;
  }

  const { promise, ready, timing } = cached;
  if (!onTiming) return promise;
  return promise.finally(() => {
    if (ready) onTiming({ source: 'cache', fetchMs: null, prepareMs: null, succeeded: true });
    else if (timing) onTiming(timing);
  });
}
