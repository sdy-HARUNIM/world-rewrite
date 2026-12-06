import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { allocateCountryId, allocateTerritoryId } from './ids';
import { createInitialWorld, deferredEntities,
  ownedTerritories, restoreWorld, serializeWorld } from './state';
import type { CountryId, WorldState } from './schema';
import { readWorldState } from './validation';

const initial = createInitialWorld();
const fresh = () => structuredClone(initial);
const unit = (state: WorldState, code: string) => state.territories.find(t => t.unitCode === code)!;
const country = (state: WorldState, ref: string) => state.countries.find(c => c.sourceRef === ref)!;
const countryId = (ref: string) => country(initial, ref).id;

describe('founding data', () => {
  it('loads 202 distinct countries, including the seven additional entities and Vatican City', () => {
    expect(initial.countries).toHaveLength(202);
    expect(new Set(initial.countries.map(c => c.id)).size).toBe(202);
    for (const ref of ['TWN','KOS','NCY','SML','COK','NIU','SADR','PSE']) {
      expect(country(initial, ref).status).toBe('active');
    }
    expect(country(initial, 'VAT')).toMatchObject({ currentName: '바티칸 시국',
      recognitionNote: expect.stringContaining('교황청') });
    const sahrawi = country(initial, 'SADR');
    expect(ownedTerritories(initial, sahrawi.id)).toEqual([]);
    expect(sahrawi.participation).toBe('undecided');
  });

  it('keeps exactly three deferred entities outside the country ID space', () => {
    expect(deferredEntities.map(c => c.reference)).toEqual(['ABH','SOS','TRN']);
    for (const entity of deferredEntities) {
      expect(entity).not.toHaveProperty('id');
      expect(country(initial, entity.reference)).toBeUndefined();
      for (const geometry of entity.relatedGeometryIds) {
        expect(initial.territories.some(t => t.geometryId === geometry)).toBe(true);
      }
    }
  });

  it('covers every real map feature exactly once in the approved three groups', () => {
    const map = JSON.parse(readFileSync(new URL('../data/map/world.geojson', import.meta.url), 'utf8'));
    expect(initial.territories).toHaveLength(265);
    expect(new Set(initial.territories.map(t => t.id)).size).toBe(265);
    expect(new Set(initial.territories.map(t => t.geometryId)))
      .toEqual(new Set(map.features.map((f: { id: string }) => f.id)));
    const size = (group: string) => initial.territories.filter(t => t.mappingClass === group).length;
    expect([size('general'), size('overseas'), size('exception')]).toEqual([179,45,41]);
  });

  it('keeps explicit founding assignments independently of record order and mutable names or codes', () => {
    const world = fresh();
    const c = country(world, 'FRA'), t = unit(world, 'GUF');
    const original = [c.id, t.id, t.geometryId];
    world.territories.reverse();
    world.countries.reverse();
    c.currentName = '새 국호';
    c.codes.iso3 = null;
    c.flagRef = 'test-flag';
    t.name = '새 영토 명칭';
    const restored = restoreWorld(serializeWorld(world));
    expect([country(restored,'FRA').id, unit(restored,'GUF').id, unit(restored,'GUF').geometryId]).toEqual(original);
    expect(country(createInitialWorld(),'FRA').currentName).not.toBe(c.currentName);
  });

  it('preserves crown dependencies, the Caribbean kingdom countries, and free association', () => {
    for (const code of ['JEY','GGY','IMN']) {
      expect(unit(initial, code)).toMatchObject({ ownerId: null, controllerId: null,
        constitution: { kind: 'crown-dependency', relatedCountryId: countryId('GBR') } });
    }
    for (const code of ['ABW','CUW','SXM']) {
      const t = unit(initial, code);
      expect(t.constitution).toMatchObject({ kind: 'kingdom-country', relatedCountryId: countryId('NLD'),
        localAdministration: t.name });
      expect(t.controllerId).toBeNull();
    }
    for (const ref of ['COK','NIU']) {
      expect(unit(initial,ref)).toMatchObject({ ownerId: countryId(ref), controllerId: countryId(ref),
        constitution: { kind: 'free-association', relatedCountryId: countryId('NZL') } });
    }
  });

  it('keeps partial or sectoral claims separate from claims on the whole unit', () => {
    for (const code of ['RUS','MAR','ISR']) {
      expect(unit(initial,code)).toMatchObject({ ownerId: null, controllerId: null, claimantIds: [],
        displayCountryId: countryId(code), ownershipStatus: 'mixed', note: expect.any(String) });
    }
    expect(unit(initial,'ATA')).toMatchObject({ claimantIds: [], controlStatus: 'special', ownerId: null,
      controllerId: null, displayCountryId: null, protection: 'antarctic-treaty', ownershipStatus: 'special' });
    expect(unit(initial,'SAH')).toMatchObject({ claimantIds: [countryId('MAR'),countryId('SADR')],
      ownerId: null, controllerId: null, protection: null, ownershipStatus: 'disputed' });
    expect(unit(initial,'KAS')).toMatchObject({ claimantIds: [countryId('IND'),countryId('PAK')],
      ownerId: null, controllerId: null, displayPolicy: 'neutral' });
  });

  it('preserves the independent administrative and claim references of individual exceptions', () => {
    expect(unit(initial,'IOT')).toMatchObject({ ownerId: null, controllerId: countryId('GBR'),
      claimantIds: [countryId('MUS'),countryId('GBR')] });
    expect(unit(initial,'FLK')).toMatchObject({ ownerId: null, controllerId: countryId('GBR'),
      displayCountryId: countryId('GBR'), claimantIds: [countryId('ARG'),countryId('GBR')] });
    for (const code of ['GAZ','WEB']) {
      expect(unit(initial,code)).toMatchObject({ ownerId: countryId('PSE'), displayCountryId: countryId('PSE'),
        controllerId: null, controlStatus: 'unresolved' });
    }
    for (const [code,ref] of [['TWN','TWN'],['KOS','KOS'],['CYN','NCY'],['SOL','SML']] as const) {
      const t = unit(initial,code);
      expect(t.ownerId).toBeNull();
      expect(t.displayCountryId).toBe(countryId(ref));
      expect(t.claimantIds.length).toBeGreaterThan(0);
      expect(t.controllerId).toBe(code === 'SOL' ? null : countryId(ref));
    }
  });
});

describe('versioned saves and independent ID allocators', () => {
  it('round-trips renamed countries, extinction, identity, succession and all territory relationships', () => {
    const w = fresh();
    const past = country(w,'SADR'), next = country(w,'MAR');
    past.status = 'extinct';
    past.successors = [next.id];
    next.predecessors = [past.id];
    next.identity.selectedName = next.currentName = '테스트 국호';
    next.identity.selectedFlagRef = next.flagRef = 'test-fixture';
    const json = serializeWorld(w);
    expect(json).not.toMatch(/"coordinates"|"path"|"d":/);
    expect(restoreWorld(json)).toEqual(w);
  });

  it('reserves sequential IDs across saves, including unmaterialized and extinct IDs', () => {
    const w = fresh();
    const id = allocateCountryId(w);
    const t = allocateTerritoryId(w);
    expect([id,t]).toEqual(['c-203','t-266']);
    w.countries.push({ ...structuredClone(country(w,'SADR')), id, sourceRef: null, status: 'extinct' });
    allocateCountryId(w); // Reserved without an object.
    const restored = restoreWorld(serializeWorld(w));
    expect(restored.countries).toHaveLength(203);
    expect(allocateCountryId(restored)).toBe('c-205');
    expect(allocateTerritoryId(restored)).toBe('t-267');
  });

  it('rejects malformed inputs, wrong field types and coordinates embedded in a save', () => {
    expect(() => restoreWorld('{')).toThrow();
    expect(() => readWorldState({})).toThrow();
    expect(() => readWorldState({ ...initial, nextCountryId: '203' })).toThrow();
    expect(() => readWorldState({ ...initial, coordinates: [] })).toThrow();
    expect(() => readWorldState({ ...initial, territories: [null] })).toThrow();
  });

  it('rejects unsupported schema and both source and converted map mismatches', () => {
    expect(() => readWorldState({ ...initial, schemaVersion: 2 })).toThrow(/schema version/);
    for (const field of ['source','geometrySha256']) {
      expect(() => readWorldState({ ...initial, mapVersion: { ...initial.mapVersion, [field]: 'other' } }))
        .toThrow(/map version/);
    }
  });

  it('rejects duplicate, reassigned, missing or invalid founding references', () => {
    const w = fresh();
    w.countries.push(w.countries[0]!);
    expect(() => readWorldState(w)).toThrow(/Duplicate country/);
    w.countries.pop();
    w.territories.push(w.territories[0]!);
    expect(() => readWorldState(w)).toThrow(/Duplicate territory/);
    w.territories.pop();
    unit(w,'GUF').geometryId = 'ne-0';
    expect(() => readWorldState(w)).toThrow(/geometry/);
    const c = country(w,'FRA');
    c.id = 'c-0';
    expect(() => readWorldState(w)).toThrow(/positive integer/);
  });

  it.each(['ownerId','controllerId','displayCountryId','claimantIds','constitution','parent'] as const)(
    'rejects nonexistent %s references', field => {
      const w = fresh(), t = unit(w,'FLK'), bad = 'c-999' as CountryId;
      if (field === 'claimantIds') t.claimantIds.push(bad);
      else if (field === 'constitution') t.constitution!.relatedCountryId = bad;
      else if (field === 'parent') t.parentTerritoryId = 't-999';
      else t[field] = bad;
      expect(() => restoreWorld(JSON.stringify(w))).toThrow();
    });

  it('rejects duplicate claims and invalid succession links while allowing historical references', () => {
    const w = fresh(), t = unit(w,'FLK'), c = country(w,'SADR');
    t.claimantIds.push(t.claimantIds[0]!);
    expect(() => readWorldState(w)).toThrow(/Duplicate claimant/);
    t.claimantIds.pop();
    c.successors = ['c-999'];
    expect(() => readWorldState(w)).toThrow(/succession/);
    c.successors = [c.id];
    expect(() => readWorldState(w)).toThrow(/succession/);
  });

  it.each(['ownerId','controllerId'] as const)('rejects an extinct current %s', role => {
    const w = fresh(), c = country(w,'SADR');
    c.status = 'extinct';
    unit(w,'GUF')[role] = c.id;
    expect(() => readWorldState(w)).toThrow(/Invalid current country/);
  });

  it('rejects rolled-back counters, holes in allocation history and an unissued object ID', () => {
    const w = fresh();
    w.nextCountryId--;
    expect(() => allocateCountryId(w)).toThrow(/counter/);
    expect(() => readWorldState(w)).toThrow(/counter/);
    w.nextCountryId++;
    w.issuedTerritoryIds[0] = 't-265';
    expect(() => readWorldState(w)).toThrow(/history/);
    w.issuedTerritoryIds[0] = 't-1';
    w.countries.push({ ...country(w,'SADR'), id: 'c-999', sourceRef: null });
    expect(() => readWorldState(w)).toThrow(/Unissued/);
  });

  it('rejects deferred entities entering the country namespace', () => {
    const w = fresh();
    w.countries.push({ ...country(w,'SADR'), id: allocateCountryId(w), sourceRef: 'ABH' });
    expect(() => readWorldState(w)).toThrow(/Deferred/);
  });

  it('rejects contradictory display, control and treaty states', () => {
    const w = fresh(), t = unit(w,'GUF');
    t.displayCountryId = countryId('BRA');
    expect(() => readWorldState(w)).toThrow(/display policy/);
    t.displayCountryId = null;
    t.controllerId = null;
    expect(() => readWorldState(w)).toThrow(/control/);
    t.controlStatus = 'unresolved';
    unit(w,'ATA').protection = null;
    expect(() => readWorldState(w)).toThrow(/treaty/);
  });
});
