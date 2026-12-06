import { validateIssuance } from './ids';
import countrySeed from '../data/world/countries.json';
import territorySeed from '../data/world/territories.json';
import deferred from '../data/world/deferred.json';
import { decodeWorld, type CountryId, type TerritoryId, type WorldState } from './schema';

export const schemaVersion = 1;
export const mapVersion = {
  source: 'Natural Earth 1:50m Admin 0 Map Units 5.1.1',
  geometrySha256: '96c97712cfe429d7614b92cc6a6b6e8f7318ea0efbe8a83be919f10373a40b80',
} as const;

const geometryIds = new Set(territorySeed.map(t => t.geometryId));
const fixedCountries = new Map(countrySeed.map(c => [c.id, c.sourceRef]));
const fixedTerritories = new Map(territorySeed.map(t => [t.id, t.geometryId]));
const deferredRefs = new Set(deferred.map(entity => entity.reference));

function requireValid(ok: boolean, message: string): asserts ok {
  if (!ok) throw new Error(message);
}

function unique<T>(ids: T[], label: string) {
  const set = new Set(ids);
  requireValid(set.size === ids.length, `Duplicate ${label}`);
  return set;
}

// Returns a structurally decoded, independent state. Only the initial factory
// checks initial counts; saves may contain additional or extinct countries.
export function readWorldState(value: unknown): WorldState {
  const state = decodeWorld(value, 'world');
  requireValid(state.schemaVersion === schemaVersion, 'Unsupported schema version');
  requireValid(state.mapVersion.source === mapVersion.source &&
    state.mapVersion.geometrySha256 === mapVersion.geometrySha256, 'Incompatible map version');
  const countries = new Map(state.countries.map(c => [c.id, c]));
  const territories = new Map(state.territories.map(t => [t.id, t]));
  requireValid(countries.size === state.countries.length, 'Duplicate country ID');
  requireValid(territories.size === state.territories.length, 'Duplicate territory ID');
  unique(state.territories.map(t => t.geometryId), 'geometry reference');
  validateIssuance('c', state.issuedCountryIds, state.nextCountryId, countries.keys());
  validateIssuance('t', state.issuedTerritoryIds, state.nextTerritoryId, territories.keys());
  for (const [id, ref] of fixedCountries) {
    requireValid(countries.get(id as CountryId)?.sourceRef === ref, `Missing or reassigned founding country ${id}`);
  }
  for (const [id, geom] of fixedTerritories) {
    requireValid(territories.get(id as TerritoryId)?.geometryId === geom, `Missing or reassigned founding geometry ${geom}`);
  }
  unique(state.countries.flatMap(c => c.sourceRef === null ? [] : [c.sourceRef]), 'source reference');
  for (const c of state.countries) {
    requireValid(c.sourceRef === null || !deferredRefs.has(c.sourceRef), `Deferred entity ${c.sourceRef}`);
    for (const links of [c.predecessors, c.successors]) {
      for (const id of unique(links, 'succession reference')) {
        requireValid(id !== c.id && countries.has(id), `Invalid succession reference ${id}`);
      }
    }
  }
  for (const t of state.territories) {
    requireValid(geometryIds.has(t.geometryId), `Unknown geometry ${t.geometryId}`);
    for (const id of [t.ownerId, t.controllerId]) {
      requireValid(id === null || countries.get(id)?.status === 'active', `Invalid current country ${id} on ${t.id}`);
    }
    for (const id of unique(t.claimantIds, 'claimant')) {
      requireValid(countries.has(id), `Unknown claimant ${id}`);
    }
    requireValid(t.displayCountryId === null || countries.has(t.displayCountryId), `Unknown display country on ${t.id}`);
    requireValid((t.displayPolicy === 'representative') === (t.displayCountryId !== null), `Invalid display policy on ${t.id}`);
    requireValid(!t.constitution || countries.has(t.constitution.relatedCountryId), `Invalid constitutional reference on ${t.id}`);
    requireValid(t.ownershipStatus !== 'assigned' || t.ownerId !== null, `Missing owner on ${t.id}`);
    requireValid(t.ownershipStatus !== 'unresolved' || t.ownerId === null, `Unexpected owner on ${t.id}`);
    requireValid((t.controlStatus === 'assigned') === (t.controllerId !== null), `Inconsistent control on ${t.id}`);
    const antarctic = t.geometryId === 'ne-1159320335';
    requireValid((t.protection === 'antarctic-treaty') === antarctic, `Invalid treaty protection on ${t.id}`);
    if (antarctic) {
      requireValid(t.ownershipStatus === 'special' && t.controlStatus === 'special' && t.ownerId === null &&
        t.displayPolicy === 'neutral' && t.claimantIds.length === 0, 'Invalid Antarctic treaty state');
    }
    const ancestors = new Set([t.id]);
    let parent = t.parentTerritoryId;
    while (parent !== null) {
      const record = territories.get(parent);
      requireValid(!!record && !ancestors.has(parent), `Invalid parent territory ${parent}`);
      ancestors.add(parent);
      parent = record.parentTerritoryId;
    }
  }
  return state;
}
