import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import payload from '../../data/access/access_payload.json';
import { createInitialWorld } from '../../world/state';
import { createSimulation } from '../state';
import { accessDataSha256, matchesAccessIdentity, neighbors, usableTerritory, validateAccess } from './access';

const world = createInitialWorld();
const row = (id: string) => world.territories.find(t => t.id === id)!;

it('WAR-01/02/03 · only the implicit simulation changes the 144 participation fields', () => {
  const fresh = createSimulation(42);
  expect(fresh.war).toMatchObject({ version: 'war-v1', mode: 'enabled', nextWarId: 1,
    warStartTick: 0, wars: [], accessDataSha256, accessDataVersion: 'dev010-access-2026-12-15-r1' });
  expect(fresh.war.controlBaseline).toHaveLength(265);
  const expected = createInitialWorld();
  for (const c of expected.countries) if (payload.approvedCountryIds.includes(c.id)) c.participation = 'eligible';
  expect(fresh.world).toEqual(expected);
  expect(expected.countries.filter(c => c.participation === 'eligible')).toHaveLength(144);
  expect(expected.countries.filter(c => c.participation === 'undecided')).toHaveLength(58);
  const custom = createInitialWorld();
  custom.countries.reverse();
  custom.territories.reverse();
  custom.countries[0]!.participation = 'ineligible';
  custom.countries[1]!.currentName = '새 이름';
  const supplied = createSimulation(42, { world: custom, startDate: '2026-12-06' });
  expect(supplied.world).toEqual(custom);
  expect(supplied.war).toEqual(fresh.war);
  expect(matchesAccessIdentity(custom)).toBe(true);
});

it('WAR-08/09/10/70 · exact detached digest, canonical bytes, both rosters and all endpoints', () => {
  const bytes = readFileSync(new URL('../../data/access/access_payload.json', import.meta.url));
  expect(bytes.byteLength).toBe(37932);
  expect(createHash('sha256').update(bytes).digest('hex')).toBe(accessDataSha256);
  const canonical = JSON.stringify(payload, (_, value) => {
    if (typeof value === 'number') expect(Number.isSafeInteger(value)).toBe(true);
    if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
    return Object.fromEntries(Object.keys(value).sort().map(k => [k, value[k]]));
  }) + '\n';
  expect(bytes.equals(Buffer.from(canonical))).toBe(true);
  validateAccess(payload, world);
  expect(Object.keys(payload)).toHaveLength(11);
  expect(payload.countryRoster).toEqual(world.countries.map(c => ({ countryId: c.id, sourceRef: c.sourceRef })));
  expect(payload.territoryRoster).toEqual(world.territories.map(t => ({ territoryId: t.id, geometryId: t.geometryId })));
  expect(new Set(payload.approvedEdges.flatMap(e => [e.territoryA, e.territoryB]))).toEqual(new Set(payload.approvedTerritoryIds));
  expect(payload.approvedEdges.filter(e => e.type === 'land')).toHaveLength(219);
  expect(payload.approvedEdges.filter(e => e.type === 'sea')).toHaveLength(17);
  const internal = payload.approvedEdges.filter(e => row(e.territoryA).ownerId === row(e.territoryB).ownerId);
  expect(internal.map(e => [e.territoryA, e.territoryB, e.type])).toEqual([
    ['t-20', 't-21', 'land'], ['t-21', 't-22', 'land'], ['t-29', 't-30', 'land'],
    ['t-104', 't-106', 'land'], ['t-104', 't-107', 'land'],
  ]);
  for (const e of payload.approvedEdges) {
    const a = row(e.territoryA).id, b = row(e.territoryB).id;
    expect(neighbors(a)).toContainEqual({ targetId: b, type: e.type });
    expect(neighbors(b)).toContainEqual({ targetId: a, type: e.type });
  }
});

it('WAR-09/10/12 · screens unsupported and ambiguous areas and limits Japan to its one link', () => {
  expect(row('t-134')).toMatchObject({ geometryId: 'ne-1159320937', ownerId: 'c-88', controllerId: 'c-88',
    ownershipStatus: 'mixed', controlStatus: 'assigned', displayPolicy: 'owner' });
  expect(usableTerritory(row('t-134'))).toBe(true);
  expect(usableTerritory({ ...row('t-134'), ownerId: 'c-1', controllerId: 'c-1' })).toBe(false);
  expect(neighbors('t-134')).toEqual([{ targetId: 't-196', type: 'sea' }]);
  expect(neighbors('t-10')).toEqual([]);
  expect(neighbors('t-38').some(n => n.targetId === 't-264')).toBe(false);
  for (const t of world.territories) {
    if (t.protection || !t.controllerId || t.claimantIds.length || t.constitution ||
        (t.ownershipStatus === 'mixed' && t.id !== 't-134')) {
      expect(usableTerritory(t)).toBe(false);
      expect(neighbors(t.id)).toEqual([]);
    }
  }
});

it('WAR-08/70 · rejects malformed data, same-count substitutions and pending keys', () => {
  const bad = (mutate: (copy: typeof payload) => void) => {
    const copy = structuredClone(payload);
    mutate(copy);
    expect(() => validateAccess(copy, world)).toThrow();
  };
  bad(p => { p.countryRoster[0]!.sourceRef = 'XXX'; });
  bad(p => { p.territoryRoster[0]!.geometryId = 'unknown'; });
  bad(p => { p.mapSha256 = 'wrong'; });
  bad(p => { p.accessRulesVersion = 'future'; });
  bad(p => { p.accessDataVersion = 'pending'; });
  bad(p => { p.approvedCountryIds[1] = p.approvedCountryIds[0]!; });
  bad(p => { p.approvedTerritoryIds[1] = p.approvedTerritoryIds[0]!; });
  bad(p => { p.approvedEdges[1] = p.approvedEdges[0]!; });
  bad(p => { p.approvedEdges[0]!.territoryB = p.approvedEdges[0]!.territoryA; });
  bad(p => { p.approvedEdges[0]!.territoryB = 't-999'; });
  bad(p => { p.approvedEdges.find(e => e.territoryA === 't-134')!.territoryB = 't-195'; });
  bad(p => { Object.assign(p, { proposedEdges: [] }); });
});
