import mapUrl from '../data/map/world.geojson?url';
import { projectUnit, type ProjectedUnit } from './projection';
import { validateWorld } from './validation';

let cached: Promise<ProjectedUnit[]> | undefined;

async function readWorld() {
  const response = await fetch(mapUrl);
  if (!response.ok) throw new Error(`Map request failed (HTTP ${response.status})`);
  const data: unknown = await response.json();
  validateWorld(data);
  return data.features.map(projectUnit);
}

// Share the in-flight request and retain only the finished SVG paths.
export function loadWorld() {
  cached ??= readWorld().catch((error: unknown) => {
    cached = undefined;
    throw error;
  });
  return cached;
}
