import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import anchors from '../data/map/markers.json';
import defaults from '../data/flags/defaults.json';
import { FlagImage, flagAsset } from '../ui/FlagImage';
import { SelectionPanel } from '../ui/SelectionPanel';
import { createInitialWorld } from '../world/state';
import { constrain, home, navigate, transform } from './camera';
import { Gestures, TAP_DISTANCE, TAP_DURATION } from './gestures';
import { countryOnly, displayedCountry, emptySelection, searchCountries, selectTerritory } from './selection';
import { WorldMap } from './WorldMap';

const view = { width: 1000, height: 500 };
const point = (x: number, y = 0) => ({ x, y });
const world = createInitialWorld();
const territory = (code: string) => world.territories.find(t => t.unitCode === code)!;
const country = (code: string) => world.countries.find(c => c.sourceRef === code)!;

describe('SVG camera', () => {
  it('fits the entire map at home and clamps both zoom limits', () => {
    expect(transform(home)).toBe('translate(0 0) scale(1)');
    expect(navigate(home, home, home, 0.001, view)).toEqual(home);
    expect(navigate(home, home, home, 50, view).k).toBe(8);
  });
  it('pans in world units and bounds both edges', () => {
    const c = { ...home, k: 2 };
    expect(navigate(c, point(350, 230), point(400, 250), 1, view)).toEqual({ x: 475, y: 240, k: 2 });
    expect(navigate(c, point(0), point(-1e6, 1e6), 1, view)).toEqual({ x: 750, y: 125, k: 2 });
  });
  it('preserves the world point under a moving pinch midpoint', () => {
    const before = { x: 510, y: 260, k: 2 };
    const from = point(620, 300), to = point(650, 315);
    const after = navigate(before, from, to, 1.5, view);
    expect(after.x + (to.x - home.x) / after.k).toBeCloseTo(before.x + (from.x - home.x) / before.k);
    expect(after.y + (to.y - home.y) / after.k).toBeCloseTo(before.y + (from.y - home.y) / before.k);
  });
  it('retains a valid center when resized and recenters a letterboxed axis', () => {
    const c = { x: 580, y: 280, k: 3 };
    expect(constrain(c, { width: 1250, height: 550 })).toEqual(c);
    expect(constrain(c, { width: 1000, height: 2500 })).toEqual({ ...c, y: 250 });
  });
});

describe('CSS pixel pointer history', () => {
  it.each([
    [0, 20, true], [TAP_DISTANCE, TAP_DURATION, true],
    [TAP_DISTANCE + 0.01, 1, false], [0, TAP_DURATION + 1, false],
    [6, 280, true],
  ])('classifies distance %s and duration %s', (dx, duration, accepted) => {
    const stream = new Gestures(vi.fn());
    stream.down(3, point(10), 100);
    expect(stream.up(3, point(10 + Number(dx)), 100 + Number(duration))).toBe(accepted);
  });
  it('counts diagonal distance and remembers the maximum after a return trip', () => {
    const motion = vi.fn(), stream = new Gestures(motion);
    stream.down(1, point(0), 100);
    stream.move(1, point(6, 6));
    expect(stream.up(1, point(0), 150)).toBe(false);
    expect(motion).toHaveBeenCalledTimes(2);
  });
  it('moves from the pinch midpoint and smoothly rebases on the remaining finger', () => {
    const motion = vi.fn(), stream = new Gestures(motion);
    stream.down(4, point(0), 0); stream.down(8, point(40), 20);
    stream.move(8, point(60));
    expect(motion).toHaveBeenLastCalledWith(point(20), point(30), 1.5);
    expect(stream.up(4, point(0), 60)).toBe(false);
    stream.move(8, point(63));
    expect(motion).toHaveBeenLastCalledWith(point(60), point(63), 1);
    expect(stream.up(8, point(63), 100)).toBe(false);
    stream.down(7, point(63), 150);
    expect(stream.up(7, point(63), 200)).toBe(true);
  });
  it('cancels interrupted contacts and ignores a duplicate capture loss after up', () => {
    const stream = new Gestures(vi.fn());
    stream.down(7, point(1), 20); stream.cancel(7);
    expect(stream.up(7, point(1), 21)).toBe(false);
    stream.down(7, point(1), 25); expect(stream.up(7, point(1), 28)).toBe(true);
    stream.cancel(7); expect(stream.up(7, point(1), 29)).toBe(false);
    stream.down(1, point(1), 30); stream.down(2, point(2), 31); stream.cancel(2);
    expect(stream.up(1, point(1), 35)).toBe(false);
    stream.down(1, point(1), 40); stream.reset(); expect(stream.up(1, point(1), 42)).toBe(false);
  });
});

describe('world selection and information', () => {
  it('selects the current owner for mainland and integrated overseas territory', () => {
    for (const code of ['FXX', 'GUF']) expect(selectTerritory(territory(code))).toEqual({
      selectedCountryId: country('FRA').id, selectedTerritoryId: territory(code).id,
    });
  });
  it('keeps representative and neutral selections independent of ownership', () => {
    for (const code of ['RUS', 'MAR', 'ISR']) {
      const t = territory(code);
      expect(t.ownerId).toBeNull();
      expect(selectTerritory(t).selectedCountryId).toBe(country(code).id);
    }
    for (const code of ['ATA', 'KAS', 'SAH']) {
      const t = territory(code);
      expect(selectTerritory(t)).toEqual({ ...emptySelection, selectedTerritoryId: t.id });
    }
  });
  it('shows white related outlines and gives the direct unit a single gold outline', () => {
    const t = territory('GUF'), france = territory('FXX');
    const units = [t, france].map(u => ({ id: u.geometryId, d: 'M0,0L1,0Z' }));
    const related = world.territories.filter(u => displayedCountry(u) === country('FRA').id);
    const svg = renderToStaticMarkup(<WorldMap units={units} world={world} selection={selectTerritory(t)} />);
    expect(svg.match(/data-highlight="country"/g)).toHaveLength(related.length - 1);
    expect(svg.match(/data-highlight="territory"/g)).toHaveLength(1);
    expect(svg.indexOf('stroke="white"')).toBeLessThan(svg.indexOf('stroke="#ffd66e"'));
    expect(svg).toContain('pointer-events="none"');
  });
  it('shows actual mixed and protected statuses without assigning missing owners', () => {
    for (const [code, label] of [['RUS', '단일 국가 미확정'], ['ATA', '남극조약 적용']] as const) {
      const html = renderToStaticMarkup(<SelectionPanel world={world} selection={selectTerritory(territory(code))}
        mode="open" setMode={() => {}} clear={() => {}} />);
      expect(html).toContain(label);
      expect(html).toContain('지배권 상태');
    }
  });
  it('links all unique marker anchors to their original land and existing country', () => {
    expect(anchors.length).toBeGreaterThan(8);
    expect(new Set(anchors.map(m => m.countryId)).size).toBe(anchors.length);
    for (const m of anchors) {
      expect(world.territories.find(t => t.geometryId === m.geometryId)?.ownerId).toBe(m.countryId);
      expect(Math.abs(m.latitude)).toBeLessThanOrEqual(90);
      expect(Math.abs(m.longitude)).toBeLessThanOrEqual(180);
    }
    expect(anchors.map(m => m.countryId)).toContain(country('VAT').id);
  });
});

describe('country search and local assets', () => {
  it('includes all 202 countries, excludes the deferred entities and supports empty results', () => {
    const all = searchCountries(world.countries, '  ');
    expect(all).toHaveLength(202);
    expect(all.some(c => ['ABH', 'SOS', 'TRN'].includes(c.sourceRef ?? ''))).toBe(false);
    expect(searchCountries(all, '존재하지 않는 이름')).toEqual([]);
  });
  it('searches normalized English, current and founding Korean names after renaming', () => {
    const c = { ...country('KOR'), currentName: '새 국호' };
    for (const term of [c.baseName.toUpperCase(), '  대한민국  ', '새 국호']) {
      expect(searchCountries([c], term)).toEqual([c]);
    }
  });
  it('selects a landless country without moving the camera or selecting a territory', () => {
    const c = country('SADR');
    expect(world.territories.some(t => t.ownerId === c.id)).toBe(false);
    expect(countryOnly(searchCountries(world.countries, c.currentName)[0]!.id)).toEqual({
      selectedCountryId: c.id, selectedTerritoryId: null,
    });
  });
  it('covers every founding country with a local SVG and keeps the fallback independent', () => {
    expect(Object.keys(defaults).sort()).toEqual(world.countries.map(c => c.id).sort());
    for (const id of [...Object.values(defaults), 'unavailable']) {
      expect(readFileSync(new URL('../../public/flags/' + id + '.svg', import.meta.url), 'utf8')).toMatch(/<svg[\s>]/);
    }
    expect(renderToStaticMarkup(<FlagImage country={country('KOR')} />)).toContain(import.meta.env.BASE_URL + 'flags/fp-kr.svg');
  });
  it('prioritizes explicit flag refs and handles missing or unknown assets', () => {
    const c = country('KOR');
    expect(flagAsset({ ...c, flagRef: 'fp-fr' })).toBe('fp-fr');
    expect(flagAsset({ ...c, flagRef: 'unknown' })).toBe('unavailable');
    expect(flagAsset({ id: 'c-999', flagRef: null })).toBe('unavailable');
  });
});
