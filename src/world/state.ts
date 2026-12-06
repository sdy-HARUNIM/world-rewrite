import countries from '../data/world/countries.json';
import territories from '../data/world/territories.json';
import deferred from '../data/world/deferred.json';
import { mapVersion, readWorldState, schemaVersion } from './validation';
import type { CountryId, WorldState } from './schema';

export const deferredEntities = deferred;

export function createInitialWorld(): WorldState {
  const countryCount = countries.length;
  const territoryCount = territories.length;
  const count = (group: string) => territories.filter(t => t.mappingClass === group).length;
  if (countryCount !== 202 || deferred.length !== 3 || territoryCount !== 265 ||
      count('general') !== 179 || count('overseas') !== 45 ||
      count('exception') !== 41) throw new Error('Initial mapping counts changed');
  return readWorldState({
    schemaVersion, mapVersion,
    countries: countries.map(c => ({
      ...c, status: 'active', flagRef: null, participation: 'undecided',
      predecessors: [], successors: [],
      identity: { foundingName: c.baseName, selectedName: null, selectedFlagRef: null },
    })),
    territories, nextCountryId: countryCount + 1, nextTerritoryId: territoryCount + 1,
    issuedCountryIds: Array.from({ length: countryCount }, (_, i) => `c-${i + 1}`),
    issuedTerritoryIds: Array.from({ length: territoryCount }, (_, i) => `t-${i + 1}`),
  });
}

export function ownedTerritories(state: WorldState, countryId: CountryId) {
  return state.territories.filter(t => t.ownerId === countryId);
}

export function serializeWorld(state: WorldState): string {
  return JSON.stringify(readWorldState(state));
}

export function restoreWorld(json: string): WorldState {
  return readWorldState(JSON.parse(json));
}
