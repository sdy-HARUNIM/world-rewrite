import type { CountryId, TerritoryId, WorldState } from './schema';

export function validateIssuance(prefix: 'c' | 't', issued: string[], next: number, records: Iterable<string>) {
  if (!Number.isSafeInteger(next) || next !== issued.length + 1) throw new Error(`Invalid ${prefix} ID counter`);
  for (const [i, id] of issued.entries()) {
    if (id !== `${prefix}-${i + 1}`) throw new Error(`Invalid ${prefix} ID history`);
  }
  const allocated = new Set(issued);
  for (const id of records) {
    if (!allocated.has(id)) throw new Error(`Unissued ID ${id}`);
  }
}

// A reservation remains in the ledger even before an object is attached.
export function allocateCountryId(state: WorldState): CountryId {
  validateIssuance('c', state.issuedCountryIds, state.nextCountryId, state.countries.map(c => c.id));
  const id: CountryId = `c-${state.nextCountryId}`;
  state.issuedCountryIds.push(id);
  state.nextCountryId++;
  return id;
}

export function allocateTerritoryId(state: WorldState): TerritoryId {
  validateIssuance('t', state.issuedTerritoryIds, state.nextTerritoryId, state.territories.map(t => t.id));
  const id: TerritoryId = `t-${state.nextTerritoryId}`;
  state.issuedTerritoryIds.push(id);
  state.nextTerritoryId++;
  return id;
}
