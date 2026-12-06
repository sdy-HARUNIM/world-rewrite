import { geoArea, geoEquirectangular, geoGraticule, geoPath } from 'd3-geo';
import type { Position } from 'geojson';
import type { MapUnit, UnitGeometry } from './validation';

export const width = 1000;
export const height = 500;
const projection = geoEquirectangular().fitExtent([[8, 4], [width - 8, height - 4]], { type: 'Sphere' });
export const projectLocation = (longitude: number, latitude: number) => projection([longitude, latitude])!;
const path = geoPath(projection).digits(4);
export const gridPath = path(geoGraticule().step([30, 30])())!;

// Each source polygon in this layer covers less than a hemisphere. A ring's
// spherical area tells us which side d3 will fill, including at the antimeridian.
function orientPolygon(rings: Position[][]): Position[][] {
  return rings.map((ring, index) => {
    const fillsLargeSide = geoArea({ type: 'Polygon', coordinates: [ring] }) > 2 * Math.PI;
    const shouldFillLargeSide = index > 0;
    return fillsLargeSide === shouldFillLargeSide ? ring : [...ring].reverse();
  });
}

export function projectGeometry(geometry: UnitGeometry): string {
  const oriented: UnitGeometry = geometry.type === 'Polygon'
    ? { type: 'Polygon', coordinates: orientPolygon(geometry.coordinates) }
    : { type: 'MultiPolygon', coordinates: geometry.coordinates.map(orientPolygon) };
  // geoEquirectangular's spherical stream clips at ±180° before projection.
  const d = path(oriented);
  if (!d || /NaN|Infinity/.test(d)) throw new Error('Invalid projected map path');
  return d;
}

export function projectUnit(unit: MapUnit) {
  return { id: unit.id, d: projectGeometry(unit.geometry) };
}

export type ProjectedUnit = ReturnType<typeof projectUnit>;
