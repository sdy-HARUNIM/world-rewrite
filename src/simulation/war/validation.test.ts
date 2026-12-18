import { describe, expect, it } from 'vitest';
import { allocateCountryId } from '../../world/ids';
import { createInitialWorld } from '../../world/state';
import { advanceTicks } from '../engine';
import { createSimulation, restoreSimulation, serializeSimulation, type SimulationState } from '../state';
import { readWar } from './validation';

function incompatibleGame() {
  const world = createInitialWorld();
  world.countries.push({ ...world.countries[0]!, id: allocateCountryId(world), sourceRef: null });
  return createSimulation(42, { world, startDate: '2026-12-06' });
}

function roundTrip(state: SimulationState) {
  const bytes = serializeSimulation(state);
  const restored = restoreSimulation(bytes);
  expect(restored).toEqual(state);
  expect(serializeSimulation(restored)).toBe(bytes);
  expect(advanceTicks(restored, 120)).toEqual(advanceTicks(state, 120));
}

// Use a real simulation for the save boundary. At day 112 the first occupation
// is waiting for peace, and a second war has progress and a battle due tomorrow.
const enabled = createSimulation(42);
const mixed = advanceTicks(enabled, 112).state;
const disabled = incompatibleGame();
const { war } = mixed;
if (war.mode !== 'enabled') throw new Error('Expected the official world');
const { wars: records } = war;
const [waiting, active] = records;
if (!waiting || !active) throw new Error('Expected two wars');

function rejectWar(state: SimulationState, warValue: unknown) {
  expect(() => readWar(JSON.parse(JSON.stringify(warValue)), state.world, state.countryStats,
    state.startDate, state.tickCount)).toThrow(/Invalid war/);
}

function reject(state: SimulationState, warValue: unknown) {
  expect(() => restoreSimulation(JSON.stringify({ ...state, war: warValue }))).toThrow();
}

// Exercise nested record invariants directly without decoding the same world
// for each single-field mutation.
function rejectRecord(index: number, changes: object) {
  const wars = records.map((row, i) => i === index ? { ...row, ...changes } : row);
  expect(() => readWar({ ...war, wars }, mixed.world, mixed.countryStats, mixed.startDate, mixed.tickCount),
    JSON.stringify(changes)).toThrow(/Invalid war/);
}

describe('WAR-52/53/69/70 · v4 war persistence', () => {
  it('continues from an occupation, waiting slots, an active front and a pending battle', () => {
    expect(waiting).toMatchObject({ status: 'awaitingPeace', stopReason: 'no_owned_base',
      occupations: [{ territoryId: 't-174', changedTick: 112 }] });
    expect(active).toMatchObject({ status: 'active', nextBattleTick: 113, fronts: [{ progress: 25 }] });
    roundTrip(mixed);
    const reversed = { ...war, controlBaseline: [...war.controlBaseline].reverse(), wars: [active, waiting] };
    expect(serializeSimulation({ ...mixed, war: reversed })).toBe(serializeSimulation(mixed));
    expect(reversed.wars[0]).toBe(active);
    expect(reversed.controlBaseline[0]?.territoryId).toBe('t-265');
  });

  it('keeps an incompatible world disabled while AI and growth continue, without war draws', () => {
    expect(disabled.war).toMatchObject({ mode: 'disabled', reason: 'incompatible_world_identity' });
    const saved = advanceTicks(disabled, 100).state;
    expect(saved.ai).not.toEqual(disabled.ai);
    expect(saved.countryStats).not.toEqual(disabled.countryStats);
    expect(saved.war).toBe(disabled.war);
    roundTrip(saved);
  });

  it('rejects missing, extra and incompatible fields instead of switching modes', () => {
    for (const state of [enabled, disabled]) {
      for (const field of Object.keys(state.war)) rejectWar(state, { ...state.war, [field]: undefined });
      for (const patch of [
        { mode: 'invalid' }, { version: 'war-v2' }, { diagnostic: null },
        { warStartTick: -1 }, { warStartTick: 0.5 }, { warStartTick: 1 }, { warStartTick: '0' },
      ]) rejectWar(state, { ...state.war, ...patch });
    }
    reject(enabled, disabled.war);
    reject(disabled, enabled.war);
    reject(disabled, { ...disabled.war, reason: 'unavailable' });
    for (const field of ['wars', 'fronts', 'occupations', 'nextWarId', 'accessDataVersion', 'accessDataSha256']) {
      for (const value of [null, []]) rejectWar(disabled, { ...disabled.war, [field]: value });
    }
    for (const patch of [
      { reason: null }, { accessDataVersion: 'pending' }, { accessDataSha256: '0'.repeat(64) },
      { nextWarId: 1 }, { nextWarId: 3.5 }, { wars: {} },
    ]) reject(mixed, { ...war, ...patch });
    for (const patch of [{ stability: 69 }, { warFatigue: 1 }]) {
      const countryStats = [{ ...disabled.countryStats[0]!, ...patch }, ...disabled.countryStats.slice(1)];
      reject({ ...disabled, countryStats }, disabled.war);
    }
  });

  it('requires a complete baseline and rejects unilateral changes to ownership or control in either mode', () => {
    for (const state of [enabled, disabled]) {
      const { controlBaseline } = state.war;
      const [first, ...others] = controlBaseline;
      for (const invalid of [others, [...controlBaseline, first], [others[0], ...others],
        ...[{ ownerId: 'c-2' }, { controllerId: 'c-999' }, { territoryId: 't-999' },
          { controllerId: 'c-2' }, { unknown: 1 }].map(patch => [{ ...first, ...patch }, ...others]),
      ]) rejectWar(state, { ...state.war, controlBaseline: invalid });
      for (const key of ['ownerId', 'controllerId'] as const) {
        const world = structuredClone(state.world);
        world.territories.find(t => t.id === 't-1')![key] = 'c-2';
        reject({ ...state, world }, state.war);
      }
    }
  });

  it('preserves pre-existing control differences without inferring an occupation', () => {
    const world = createInitialWorld();
    world.territories.find(t => t.id === 't-174')!.controllerId = 'c-2';
    const custom = createSimulation(42, { world, startDate: enabled.startDate });
    expect(custom.war).toMatchObject({ mode: 'enabled', wars: [] });
    expect(restoreSimulation(serializeSimulation(custom)).world).toEqual(world);
    reject(mixed, { ...war, controlBaseline: custom.war.controlBaseline });
    const withoutOccupation = { ...waiting, occupations: [] };
    reject(mixed, { ...war, wars: [withoutOccupation, active] });
    const reverted = structuredClone(mixed.world);
    reverted.territories.find(t => t.id === 't-174')!.controllerId = 'c-127';
    reject({ ...mixed, world: reverted }, war);
  });

  it('checks war identities, participant slots, start phase, date and access', () => {
    for (const changes of [
      { id: 'w-1' }, { id: 'w-02' }, { id: 'w-3' }, { extra: null }, { status: 'finished' },
      { attackerId: active.defenderId }, { defenderId: waiting.attackerId }, { defenderId: 'c-999' },
      { startedTick: 97 }, { startedTick: 91, startedDate: '2027-03-07' }, { startedDate: '2027-03-15' },
      ...[[], ['t-142', 't-142'], ['t-10'], ['t-201'], ['t-174']].map(attacker =>
        ({ startingTerritories: { ...active.startingTerritories, attacker } })),
    ]) rejectRecord(1, changes);
    reject(mixed, { ...war, warStartTick: 8 });
    expect(restoreSimulation(JSON.stringify({ ...mixed, war: { ...war, warStartTick: 7 } })).war.warStartTick).toBe(7);
    const world = structuredClone(mixed.world);
    world.countries.find(c => c.id === active.attackerId)!.participation = 'undecided';
    reject({ ...mixed, world }, war);
    const countryStats = mixed.countryStats.map(s => s.countryId === active.defenderId ? { ...s, stability: 25 } : s);
    reject({ ...mixed, countryStats }, war);
  });

  it('checks the battle clock, sides, counters, win probability and actual route', () => {
    for (const changes of [
      { nextBattleTick: 112 }, { nextBattleTick: 114 }, { nextBattleTick: null },
      { attackerWins: 0 }, { attackerWins: -1, defenderWins: 2 }, { battleCount: 0 }, { lastBattle: null },
      { awaitingSinceTick: 112 }, { stopReason: 'stalemate' }, { outcomeHint: 'undetermined' },
      { lastCaptureTick: 106 }, { lastCaptureTick: 108 },
    ]) rejectRecord(1, changes);
    for (const patch of [
      { tick: 105 }, { winnerId: 'c-2' }, { opponentId: active.attackerId }, { targetId: 't-174' },
      { accessType: 'sea' }, { winBps: 999 }, { winBps: 9001 }, { winBps: 4500.5 },
      { progressBefore: -1 }, { progressAfter: 24 }, { extra: true },
    ]) rejectRecord(1, { lastBattle: { ...active.lastBattle, ...patch } });
    rejectRecord(1, {
      lastBattle: { ...active.lastBattle, actorId: active.defenderId, opponentId: active.attackerId,
        targetId: 't-142', progressAfter: 0 }, fronts: [],
    });
    rejectRecord(1, { lastBattle: { ...active.lastBattle, progressBefore: 25, progressAfter: 50 },
      fronts: [{ ...active.fronts[0], progress: 50 }] });
  });

  it('rejects duplicate, stale and impossible progress or occupation records', () => {
    const front = active.fronts[0]!;
    rejectRecord(1, { fronts: [] });
    rejectRecord(1, { fronts: [front, front] });
    for (const patch of [
      { actorId: 'c-2' }, { targetId: 't-142' }, { targetId: 't-174' },
      { progress: 0 }, { progress: 100 }, { progress: 25.5 }, { progress: 24 },
    ]) rejectRecord(1, { fronts: [{ ...front, ...patch }] });
    const occupation = waiting.occupations[0]!;
    rejectRecord(0, { occupations: [occupation, occupation] });
    for (const patch of [
      { territoryId: 't-10' }, { territoryId: 't-201' }, { controllerId: 'c-127' },
      { changedTick: 35 }, { changedTick: 105 }, { changedTick: 111 }, { changedTick: 119 },
    ]) rejectRecord(0, { occupations: [{ ...occupation, ...patch }] });
  });

  it('retains the original depletion reason after military growth above zero', () => {
    const before = advanceTicks(enabled, 41).state;
    const countryStats = before.countryStats.map(s => s.countryId === waiting.defenderId
      ? { ...s, militaryMilli: 1, militaryCarry: -500_000_000_000_000 } : s);
    const after = advanceTicks({ ...before, countryStats }, 1).state;
    expect(after.countryStats.find(s => s.countryId === waiting.defenderId)?.militaryMilli).toBe(0);
    expect(after.war).toMatchObject({ wars: [{ stopReason: 'military_depleted', awaitingSinceTick: 42 }] });
    const later = restoreSimulation(serializeSimulation(advanceTicks(after, 21).state));
    expect(later.countryStats.find(s => s.countryId === waiting.defenderId)?.militaryMilli).toBeGreaterThan(0);
    expect(later.war).toEqual(after.war);
  });

  it('rejects impossible waiting states and preserves historical stop information', () => {
    for (const changes of [
      { stopReason: null }, { stopReason: 'unknown' }, { stopReason: 'stalemate', outcomeHint: 'undetermined' },
      { outcomeHint: null }, { outcomeHint: 'undetermined' }, { outcomeHint: 'winner' },
      { awaitingSinceTick: 111 }, { awaitingSinceTick: 113 }, { awaitingSinceTick: null },
      { nextBattleTick: 119 }, { lastCaptureTick: 35 }, { fronts: active.fronts },
    ]) rejectRecord(0, changes);
    const later = advanceTicks(mixed, 180).state;
    const restored = restoreSimulation(serializeSimulation(later));
    expect(restored.war.mode === 'enabled' && restored.war.wars[0]).toEqual(waiting);
  });
});
