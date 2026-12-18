// Synthetic saves for the integration, playback and browser tests only.
// Stage the slots on their real phases. The production engine computes every
// battle, including progress, costs, loss of access and control changes.
import type { CountryId } from '../../world/schema';
import { createInitialWorld } from '../../world/state';
import { advanceTick, advanceTicks } from '../engine';
import { createSimulation, restoreSimulation, serializeSimulation, type SimulationState } from '../state';
import { startingBases } from './proposals';
import { firstOffset, type WarRecord } from './types';

type Entry = [number, CountryId, CountryId];

function scenario(starts: Entry[], end: number): SimulationState {
  const official = createSimulation(42).world;
  const base = createSimulation(42, { world: createInitialWorld(), startDate: '2026-12-06' });
  const bases = startingBases(official, base.war.controlBaseline);
  let state = advanceTicks(base, starts[0]![0]).state;
  while (state.tickCount < end) {
    const { war, tickCount: tick } = state;
    if (war.mode !== 'enabled') throw new Error('Expected official world');
    const wars = [...war.wars];
    for (const [start, attackerId, defenderId] of starts) {
      if (tick !== start) continue;
      const id = `w-${wars.length + 1}` as const;
      const record: WarRecord = {
        id, attackerId, defenderId, startedTick: tick, startedDate: state.currentDate, status: 'active',
        startingTerritories: { attacker: bases.get(attackerId)!, defender: bases.get(defenderId)! },
        nextBattleTick: tick + firstOffset(id), battleCount: 0, attackerWins: 0, defenderWins: 0,
        lastCaptureTick: tick, fronts: [], occupations: [], lastBattle: null,
        awaitingSinceTick: null, stopReason: null, outcomeHint: null,
      };
      wars.push(record);
    }
    const busy = new Set(wars.flatMap(w => [w.attackerId, w.defenderId]));
    const countries = official.countries.map(c => busy.has(c.id) ? c : { ...c, participation: 'undecided' as const });
    const first = wars[0]!;
    // Fixed pre-draw states in this synthetic input give w-1 seven wins,
    // followed by seven defender wins. No rule or RNG substitution.
    const actorWins = (first.battleCount % 2 === 0) === (first.battleCount < 7);
    const rng = first.nextBattleTick === tick + 1 ? { ...state.rng, state: actorWins ? 7 : 4 } : state.rng;
    state = advanceTick({ ...state, world: { ...state.world, countries }, rng,
      war: { ...war, wars, nextWarId: wars.length + 1 } }).state;
  }
  return restoreSimulation(serializeSimulation({ ...state, rng: { ...state.rng, state: starts.length === 1 ? 7 : 5 },
    world: { ...state.world, countries: official.countries } }));
}

export function loadScenario() {
  // August 1, 2027 (238) is both a month boundary and a Sunday.
  return scenario([
    [189, 'c-192', 'c-1'], [196, 'c-37', 'c-2'], [196, 'c-5', 'c-138'],
    [203, 'c-70', 'c-3'], [203, 'c-6', 'c-23'], [210, 'c-55', 'c-4'],
    [217, 'c-184', 'c-7'], [217, 'c-8', 'c-94'], [224, 'c-45', 'c-10'],
    [224, 'c-81', 'c-11'], [231, 'c-14', 'c-15'], [231, 'c-18', 'c-82'],
  ], 237);
}

export function recaptureScenario() {
  return scenario([[49, 'c-60', 'c-13']], 146);
}
