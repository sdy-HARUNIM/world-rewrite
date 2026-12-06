import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Polygon, Position } from 'geojson';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { projectGeometry, projectUnit } from './projection';
import { validateWorld } from './validation';
import { territoryColors } from './colors';
import { createInitialWorld } from '../world/state';
import { WorldMap } from './WorldMap';

const bytes = readFileSync(new URL('../data/map/world.geojson', import.meta.url));
const data: unknown = JSON.parse(bytes.toString());
validateWorld(data);
const units = data.features;
const projected = units.map(projectUnit);
const world = createInitialWorld();
const byCode = new Map(units.map((u, index) => [u.properties.GU_A3, projected[index]!.d]));

// Sample the emitted straight-line SVG subpaths using the renderer's even-odd
// fill rule. This checks the displayed side of the boundary after clipping.
function filled(d: string, lon: number, lat: number) {
  const x = 500 + lon * 984 / 360;
  const y = 250 - lat * 492 / 180;
  let inside = false;
  for (const subpath of d.match(/M[^Z]+Z/g) ?? []) {
    const points = subpath.slice(1, -1).split('L').map(pair => pair.split(',').map(Number));
    for (let i = 0; i < points.length; i++) {
      const a = points[i]!;
      const b = points[(i + 1) % points.length]!;
      if ((a[1]! > y) !== (b[1]! > y) &&
          x < a[0]! + (y - a[1]!) * (b[0]! - a[0]!) / (b[1]! - a[1]!)) inside = !inside;
    }
  }
  return inside;
}

const box: Position[] = [[0, 0], [5, 0], [5, 5], [0, 5], [0, 0]];
const polygon: Polygon = { type: 'Polygon', coordinates: [box] };

describe('pinned 1:50m map units', () => {
  it('validates every coordinate and unique ID and matches the converted release', () => {
    expect(() => validateWorld(data)).not.toThrow();
    expect(units).toHaveLength(265);
    expect(createHash('sha256').update(bytes).digest('hex')).toBe('96c97712cfe429d7614b92cc6a6b6e8f7318ea0efbe8a83be919f10373a40b80');
  });

  it('preserves source polygon parts, holes, vertices and RFC winding', () => {
    let parts = 0, holes = 0, vertices = 0;
    for (const { geometry } of units) {
      const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
      parts += polygons.length;
      for (const rings of polygons) {
        holes += rings.length - 1;
        rings.forEach((ring, index) => {
          vertices += ring.length;
          const twiceArea = ring.slice(1).reduce((sum, p, j) => {
            const q = ring[j]!;
            return sum + q[0]! * p[1]! - p[0]! * q[1]!;
          }, 0);
          expect(twiceArea > 0).toBe(index === 0);
        });
      }
    }
    expect([parts, holes, vertices]).toEqual([1628, 13, 100218]);
  });

  it('rejects duplicate unit IDs', () => {
    expect(() => validateWorld({ type: 'FeatureCollection', features: [units[0], units[0]] })).toThrow(/Duplicate/);
  });

  it('rejects empty or malformed geometry, broken rings and invalid coordinates', () => {
    const invalid: unknown[] = [
      null, { type: 'Point', coordinates: [0, 0] }, { type: 'MultiPolygon', coordinates: [] },
      { ...polygon, coordinates: [] }, { ...polygon, coordinates: [[]] },
      { ...polygon, coordinates: [box.slice(1)] }, { ...polygon, coordinates: [box.slice(0, 3)] },
    ];
    for (const point of [[181, 0], [0, -91], [NaN, 0], [0, Infinity]]) {
      invalid.push({ ...polygon, coordinates: [[box[0], point, ...box.slice(2)]] });
    }
    for (const geometry of invalid) {
      expect(() => validateWorld({ type: 'FeatureCollection', features: [{ ...units[0], geometry }] })).toThrow();
    }
  });
});

describe('spherical geometry to SVG', () => {
  it('fills the small polygon for either winding without mutating the source', () => {
    const original = JSON.stringify(box);
    for (const ring of [box, [...box].reverse()]) {
      const d = projectGeometry({ ...polygon, coordinates: [ring] });
      expect(filled(d, 2, 2)).toBe(true);
      expect(filled(d, -90, 45)).toBe(false);
    }
    expect(JSON.stringify(box)).toBe(original);
  });

  it('keeps both islands of a MultiPolygon and the sea between them', () => {
    const second = box.map(([x, y]) => [x! + 20, y!]);
    const d = projectGeometry({ type: 'MultiPolygon', coordinates: [[box], [second]] });
    expect([2, 12, 22].map(lon => filled(d, lon, 2))).toEqual([true, false, true]);
  });

  it('preserves a hole even if its winding needs correction independently', () => {
    const hole = [[1, 1], [3, 1], [3, 3], [1, 3], [1, 1]];
    for (const inner of [hole, [...hole].reverse()]) {
      const d = projectGeometry({ ...polygon, coordinates: [box, inner] });
      expect(filled(d, 2, 2)).toBe(false);
      expect(filled(d, 4, 4)).toBe(true);
    }
    expect(filled(byCode.get('ZAF')!, 28.25, -29.6)).toBe(false);
    expect(filled(byCode.get('LSO')!, 28.25, -29.6)).toBe(true);
  });

  it('clips a dateline crossing onto both margins without a Greenwich bridge', () => {
    const d = projectGeometry({ ...polygon, coordinates: [[[179,-5],[-179,-5],[-179,5],[179,5],[179,-5]]] });
    expect([-179.5, 0, 179.5].map(lon => filled(d, lon, 0))).toEqual([true, false, true]);
    expect(filled(byCode.get('FJI')!, 0, -17)).toBe(false);
  });

  it('keeps Antarctica in the southern polar band and the Arctic Ocean open', () => {
    const d = byCode.get('ATA')!;
    expect(filled(d, 0, -85)).toBe(true);
    expect(filled(d, 0, 85)).toBe(false);
    const ys = [...d.matchAll(/,(-?[\d.]+)/g)].map(match => Number(match[1]));
    expect(Math.min(...ys)).toBeGreaterThan(410);
    expect(Math.max(...ys)).toBeCloseTo(496, 1);
  });

  it('places land on all continents and French Guiana in its own source unit', () => {
    const samples: [string, number, number][] = [
      ['KOR',127,37.5], ['FXX',2.35,48.85], ['NER',8,16], ['USA',-100,40],
      ['BRA',-47,-15], ['AUS',134,-25], ['ATA',0,-85], ['GUF',-53.2,4],
    ];
    for (const [code, lon, lat] of samples) expect(filled(byCode.get(code)!, lon, lat), code).toBe(true);
    expect(filled(byCode.get('FXX')!, -53.2, 4)).toBe(false);
  });

  it('assigns reproducible country colors independently of feature order', () => {
    const fills = territoryColors(world);
    const reordered = createInitialWorld();
    reordered.territories.reverse();
    reordered.countries.reverse();
    expect(territoryColors(reordered)).toEqual(fills);
    for (const p of projected) expect(fills.get(p.id)).toMatch(/^#[0-9a-f]{6}$/);
    expect(new Set(fills.values()).size).toBeGreaterThan(1);
  });

  it('renders every real unit and ring, including the smallest source parts', () => {
    const svg = renderToStaticMarkup(<WorldMap units={projected} world={world} />);
    expect(svg.match(/data-unit=/g)).toHaveLength(265);
    expect(svg).not.toMatch(/NaN|Infinity| d=""/);
    units.forEach(({geometry}, i) => {
      const rings = geometry.type === 'Polygon' ? geometry.coordinates : geometry.coordinates.flat();
      expect(projected[i]!.d.match(/M/g)).toHaveLength(rings.length);
    });
    expect(byCode.has('VAT') && byCode.has('NRU') && byCode.has('TUV')).toBe(true);
  });
});
