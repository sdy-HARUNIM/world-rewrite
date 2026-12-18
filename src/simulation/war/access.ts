import payload from '../../data/access/access_payload.json';
import { accessDataSha256, accessDataVersion } from '../../data/access/version';
import type { CountryId, Territory, TerritoryId, WorldState } from '../../world/schema';
import { createInitialWorld } from '../../world/state';
import { numeric, type AccessType, type WarState } from './types';

export { accessDataSha256, accessDataVersion };

function requireAccess(condition: boolean): asserts condition {
  if (!condition) throw new Error('Invalid official access data');
}

function keys(row: object, fields: string) {
  return Object.keys(row).sort().join(' ') === fields;
}

function sorted(ids: string[]) {
  return ids.every((id, i) => !i || numeric(id) > numeric(ids[i - 1]!));
}

function matchesRoster(world: WorldState, data: typeof payload) {
  const countries = new Map(world.countries.map(c => [c.id as string, c.sourceRef]));
  const territories = new Map(world.territories.map(t => [t.id as string, t.geometryId]));
  return world.mapVersion.geometrySha256 === data.mapSha256 &&
    countries.size === world.countries.length && countries.size === data.countryRoster.length &&
    territories.size === world.territories.length && territories.size === data.territoryRoster.length &&
    data.countryRoster.every(c => countries.get(c.countryId) === c.sourceRef && countries.delete(c.countryId)) &&
    data.territoryRoster.every(t => territories.get(t.territoryId) === t.geometryId && territories.delete(t.territoryId));
}

function allowedPolicy(t: Territory) {
  if (!t.ownerId || !t.controllerId || t.protection || t.constitution || t.parentTerritoryId ||
      t.claimantIds.length || t.controlStatus !== 'assigned' || t.displayPolicy !== 'owner') return false;
  if (t.id === 't-134') {
    return t.geometryId === 'ne-1159320937' && t.ownerId === 'c-88' &&
      t.mappingClass === 'exception' && t.ownershipStatus === 'mixed';
  }
  return t.mappingClass === 'general' && t.ownershipStatus === 'assigned';
}

// Vite verifies the detached digest before bundling. Check the domain contract
// once against the founding roster, independently of a player's saved world.
export function validateAccess(data: typeof payload, founding: WorldState) {
  requireAccess(keys(data, 'accessDataVersion accessRulesVersion approvedCountryIds approvedEdges approvedTerritoryIds countryRoster mapSha256 rulesetVersion schemaVersion territoryRoster warVersion') &&
    data.accessDataVersion === accessDataVersion && data.accessRulesVersion === 'access-v1' &&
    data.schemaVersion === 1 && data.rulesetVersion === 'ruleset-v4' && data.warVersion === 'war-v1' &&
    matchesRoster(founding, data) && data.countryRoster.length === 202 && data.territoryRoster.length === 265 &&
    data.countryRoster.every(c => keys(c, 'countryId sourceRef')) && sorted(data.countryRoster.map(c => c.countryId)) &&
    data.territoryRoster.every(t => keys(t, 'geometryId territoryId')) && sorted(data.territoryRoster.map(t => t.territoryId)));
  const { approvedCountryIds: countries, approvedTerritoryIds: ids, approvedEdges: edges } = data;
  requireAccess(countries.length === 144 && ids.length === 150 && edges.length === 236 &&
    sorted(countries) && sorted(ids) && !ids.includes('t-10'));
  const territories = new Map(founding.territories.map(t => [t.id as string, t]));
  const endpoints = new Set<string>();
  const participants = new Set<string>();
  let land = 0;
  let lastA = 0, lastB = 0;
  for (const [i, edge] of edges.entries()) {
    const pinned = payload.approvedEdges[i]!;
    requireAccess(edge.territoryA === pinned.territoryA && edge.territoryB === pinned.territoryB && edge.type === pinned.type);
    const a = territories.get(edge.territoryA);
    const b = territories.get(edge.territoryB);
    requireAccess(keys(edge, 'territoryA territoryB type') && (edge.type === 'land' || edge.type === 'sea') &&
      !!a && !!b && numeric(a.id) < numeric(b.id) &&
      (numeric(a.id) > lastA || (numeric(a.id) === lastA && numeric(b.id) > lastB)));
    lastA = numeric(a.id);
    lastB = numeric(b.id);
    if (edge.type === 'land') land++;
    for (const t of [a, b]) {
      requireAccess(allowedPolicy(t) && t.ownerId === t.controllerId);
      if (t.id === 't-134') requireAccess(b.id === 't-196' && edge.type === 'sea');
      endpoints.add(t.id);
      if (a.ownerId !== b.ownerId) participants.add(t.ownerId!);
    }
  }
  requireAccess(land === 219 && endpoints.size === ids.length && ids.every(id => endpoints.has(id)) &&
    participants.size === countries.length && countries.every(id => participants.has(id)));
}

validateAccess(payload, createInitialWorld());
export const approvedCountries: ReadonlySet<CountryId> = new Set(payload.approvedCountryIds as CountryId[]);
const approvedTerritories = new Set(payload.approvedTerritoryIds);
type Connection = { targetId: TerritoryId; type: AccessType };
const graph = new Map<TerritoryId, Connection[]>();
for (const id of approvedTerritories) graph.set(id as TerritoryId, []);
for (const { territoryA, territoryB, type } of payload.approvedEdges) {
  const a = territoryA as TerritoryId, b = territoryB as TerritoryId;
  graph.get(a)!.push({ targetId: b, type: type as AccessType });
  graph.get(b)!.push({ targetId: a, type: type as AccessType });
}

export function neighbors(id: TerritoryId): readonly Connection[] {
  return graph.get(id) ?? [];
}

export function usableTerritory(t: Territory) {
  return approvedTerritories.has(t.id) && allowedPolicy(t);
}

export function matchesAccessIdentity(world: WorldState) {
  return matchesRoster(world, payload);
}

export function createWar(world: WorldState, warStartTick: number): WarState {
  const controlBaseline = world.territories.map(({ id, ownerId, controllerId }) =>
    ({ territoryId: id, ownerId, controllerId })).sort((a, b) => numeric(a.territoryId) - numeric(b.territoryId));
  const base = { version: 'war-v1', warStartTick, controlBaseline } as const;
  return matchesAccessIdentity(world)
    ? { ...base, mode: 'enabled', accessDataVersion, accessDataSha256, nextWarId: 1, wars: [] }
    : { ...base, mode: 'disabled', reason: 'incompatible_world_identity' };
}
