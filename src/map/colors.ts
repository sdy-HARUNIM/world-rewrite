import type { WorldState } from '../world/schema';
import { displayedCountry } from './selection';

export const neutralColor = '#ccd0c9';

export function territoryColors(state: WorldState): Map<string, string> {
  const palette = new Map(state.countries.map(c => [c.id, c.color]));
  const fills = new Map<string, string>();
  for (const t of state.territories) {
    const id = displayedCountry(t);
    const fill = id === null ? neutralColor : palette.get(id);
    if (!fill) throw new Error(`Missing country color for ${t.id}`);
    fills.set(t.geometryId, fill);
  }
  return fills;
}
