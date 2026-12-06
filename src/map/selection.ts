import type { Country, CountryId, Territory, TerritoryId } from '../world/schema';
import foundingCountries from '../data/world/countries.json';

export interface Selection {
  selectedCountryId: CountryId | null;
  selectedTerritoryId: TerritoryId | null;
}

export const emptySelection: Selection = { selectedCountryId: null, selectedTerritoryId: null };
export const countryOnly = (id: CountryId): Selection => ({ selectedCountryId: id, selectedTerritoryId: null });

export function displayedCountry(t: Territory) {
  if (t.displayPolicy === 'neutral') return null;
  return t.displayPolicy === 'owner' ? t.ownerId : t.displayCountryId;
}

export function selectTerritory(t: Territory): Selection {
  return { selectedCountryId: displayedCountry(t), selectedTerritoryId: t.id };
}

const koreanNames = new Map(foundingCountries.map(c => [c.id, c.currentName]));
const normalize = (s: string) => s.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');

export function searchCountries(countries: Country[], query: string) {
  const text = normalize(query);
  return countries.filter(c => [c.currentName, c.baseName, koreanNames.get(c.id) ?? '']
    .some(name => normalize(name).includes(text)));
}
