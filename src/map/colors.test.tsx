import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { createInitialWorld, ownedTerritories } from '../world/state';
import type { WorldState } from '../world/schema';
import { WorldMap } from './WorldMap';
import { neutralColor, territoryColors } from './colors';
import { loadWorld } from './loadWorld';
import { projectUnit, type ProjectedUnit } from './projection';
import { validateWorld } from './validation';

const bytes = readFileSync(new URL('../data/map/world.geojson', import.meta.url), 'utf8');
const data: unknown = JSON.parse(bytes);
validateWorld(data);
const guiana = projectUnit(data.features.find(f => f.properties.GU_A3 === 'GUF')!);
const country = (world: WorldState, ref: string) => world.countries.find(c => c.sourceRef === ref)!;
const unit = (world: WorldState, code: string) => world.territories.find(t => t.unitCode === code)!;

function svgPath(projected: ProjectedUnit, world: WorldState) {
  const svg = renderToStaticMarkup(<WorldMap units={[projected]} world={world} />);
  const match = svg.match(/data-unit="[^"]+" d="([^"]+)" fill="(#[0-9a-f]+)"/i);
  if (!match) throw new Error('Expected a painted territory path');
  return { d: match[1], fill: match[2] };
}

describe('SVG country colors', () => {
  it('uses one country color for mainland France and its overseas Guiana unit', () => {
    const w = createInitialWorld(), colors = territoryColors(w);
    expect(colors.get(unit(w,'FXX').geometryId)).toBe(country(w,'FRA').color);
    expect(svgPath(guiana,w).fill).toBe(country(w,'FRA').color);
    for (const [a, b] of [['CAN','USA'],['USA','MEX'],['KOR','PRK'],['IND','PAK']] as const) {
      expect(country(w,a).color).not.toBe(country(w,b).color);
    }
  });

  it('changes actual SVG fill on transfer and preserves the same path on control-only changes', () => {
    const w = createInitialWorld(), t = unit(w,'GUF'), brazil = country(w,'BRA');
    const original = svgPath(guiana,w);
    t.controllerId = brazil.id;
    expect(t.ownerId).toBe(country(w,'FRA').id);
    expect(svgPath(guiana,w)).toEqual(original);
    t.ownerId = brazil.id;
    expect(brazil.color).not.toBe(original.fill);
    expect(svgPath(guiana,w)).toEqual({ d: original.d, fill: brazil.color });
    expect(ownedTerritories(w,brazil.id)).toContain(t);
    expect(ownedTerritories(w,country(w,'FRA').id)).not.toContain(t);
  });

  it('uses approved representative or neutral colors independently of possession and claims', () => {
    const w = createInitialWorld(), colors = territoryColors(w);
    for (const [code,ref] of [['RUS','RUS'],['MAR','MAR'],['ISR','ISR'],['TWN','TWN'],
      ['KOS','KOS'],['CYN','NCY'],['SOL','SML'],['GAZ','PSE'],['WEB','PSE'],['FLK','GBR']] as const) {
      expect(colors.get(unit(w,code).geometryId)).toBe(country(w,ref).color);
    }
    for (const code of ['SAH','KAS','ATA']) expect(colors.get(unit(w,code).geometryId)).toBe(neutralColor);
    const falklands = unit(w,'FLK'), argentina = country(w,'ARG');
    const claims = [...falklands.claimantIds];
    falklands.displayCountryId = argentina.id;
    expect(territoryColors(w).get(falklands.geometryId)).toBe(argentina.color);
    expect([falklands.ownerId,falklands.controllerId,falklands.claimantIds]).toEqual([null,country(w,'GBR').id,claims]);
    expect(ownedTerritories(w,argentina.id)).not.toContain(falklands);
  });

  it('reuses the loaded projected paths between concurrent loads and successive state renders', async () => {
    const fetchMap = vi.fn().mockResolvedValue(new Response(bytes));
    vi.stubGlobal('fetch', fetchMap);
    try {
      const [first, second] = await Promise.all([loadWorld(), loadWorld()]);
      expect(first).toBe(second);
      const path = first.find(p => p.id === guiana.id)!;
      const w = createInitialWorld();
      const before = svgPath(path,w);
      country(w,'FRA').color = '#abcd12';
      expect(svgPath(path,w)).toEqual({ d: before.d, fill: '#abcd12' });
      expect(await loadWorld()).toBe(first);
      expect(fetchMap).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
