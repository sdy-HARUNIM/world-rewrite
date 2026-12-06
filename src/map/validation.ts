import type { Feature, MultiPolygon, Polygon } from 'geojson';

interface UnitProperties {
  NE_ID: number;
  GU_A3: string;
  ADM0_A3: string;
  SOV_A3: string;
  GEOUNIT: string;
  CONTINENT: string;
}

export type UnitGeometry = Polygon | MultiPolygon;
export type MapUnit = Feature<UnitGeometry, UnitProperties> & { id: string };
export interface WorldData {
  type: 'FeatureCollection';
  features: MapUnit[];
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function position(value: unknown): value is [number, number] {
  return Array.isArray(value) && value.length === 2 &&
    Number.isFinite(value[0]) && Math.abs(value[0]) <= 180 &&
    Number.isFinite(value[1]) && Math.abs(value[1]) <= 90;
}

function validPolygon(rings: unknown): boolean {
  return Array.isArray(rings) && rings.length > 0 && rings.every((ring: unknown) => {
    if (!Array.isArray(ring) || ring.length < 4 || !ring.every(position)) return false;
    const first = ring[0]!;
    const last = ring[ring.length - 1]!;
    return first[0] === last[0] && first[1] === last[1];
  });
}

export function validateWorld(value: unknown): asserts value is WorldData {
  if (!record(value) || value.type !== 'FeatureCollection' ||
      !Array.isArray(value.features) || !value.features.length) {
    throw new Error('Expected a nonempty map FeatureCollection');
  }
  const ids = new Set<string>();
  for (const unit of value.features) {
    if (!record(unit) || unit.type !== 'Feature' || !record(unit.properties)) {
      throw new Error('Invalid map feature');
    }
    const p = unit.properties;
    if (!Number.isSafeInteger(p.NE_ID) || typeof unit.id !== 'string' || unit.id !== `ne-${p.NE_ID}` ||
        !['GU_A3', 'ADM0_A3', 'SOV_A3', 'GEOUNIT', 'CONTINENT'].every(k => typeof p[k] === 'string' && p[k] !== '')) {
      throw new Error('Invalid Natural Earth map unit identifiers or properties');
    }
    if (ids.has(unit.id)) throw new Error(`Duplicate map unit: ${unit.id}`);
    ids.add(unit.id);
    const g = unit.geometry;
    if (!record(g) || !(g.type === 'Polygon' && validPolygon(g.coordinates) ||
        g.type === 'MultiPolygon' && Array.isArray(g.coordinates) && g.coordinates.length &&
        g.coordinates.every(validPolygon))) {
      throw new Error(`Invalid polygon geometry: ${unit.id}`);
    }
  }
}

export function validateInitialGeometry(data: WorldData, expected: ReadonlySet<string>) {
  const actual = new Set(data.features.map(unit => unit.id));
  const missing = [...expected].filter(id => !actual.has(id));
  const unexpected = [...actual].filter(id => !expected.has(id));
  if (missing.length || unexpected.length) {
    throw new Error(`Initial map unit mismatch. Missing: ${missing.join(', ') || 'none'}. Unexpected: ${unexpected.join(', ') || 'none'}.`);
  }
}
