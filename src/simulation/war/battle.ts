import type { Country, CountryId, Territory, TerritoryId } from '../../world/schema';
import { split } from '../growth';
import { nextRandom } from '../random';
import type { SimulationState } from '../state';
import { carryScale, limits, validateValues, type CountryStats } from '../stats';
import { approvedCountries, neighbors, usableTerritory } from './access';
import { halfUp, powerShare } from './math';
import { numeric, type AccessType, type OutcomeHint, type StopReason, type WarMetrics, type WarRecord } from './types';

type Territories = ReadonlyMap<TerritoryId, Territory>;
type Route = { sourceId: TerritoryId; targetId: TerritoryId; type: AccessType };
type Stop = { stopReason: StopReason; outcomeHint: OutcomeHint };

function hasRoot(ids: readonly TerritoryId[], side: CountryId, territories: Territories) {
  return ids.some(id => {
    const t = territories.get(id)!;
    return t.ownerId === side && t.controllerId === side && usableTerritory(t);
  });
}

// Occupied territory can extend a connected component, but never seed one.
export function battleRoutes(war: WarRecord, actorId: CountryId, territories: Territories): Route[] {
  const { attacker, defender } = war.startingTerritories;
  const attacking = war.attackerId === actorId;
  const opponentId = attacking ? war.defenderId : war.attackerId;
  const own = attacking ? attacker : defender;
  const other = attacking ? defender : attacker;
  const reached = new Set(own.filter(id => {
    const t = territories.get(id)!;
    return t.controllerId === actorId && t.ownerId === actorId && usableTerritory(t);
  }));
  const routes: Route[] = [];
  // Set iteration visits newly added nodes once, in insertion order.
  for (const sourceId of reached) {
    for (const { targetId, type } of neighbors(sourceId)) {
      if (reached.has(targetId) || (!own.includes(targetId) && !other.includes(targetId))) continue;
      const t = territories.get(targetId)!;
      if (!usableTerritory(t) || t.ownerId !== (own.includes(targetId) ? actorId : opponentId)) continue;
      if (t.controllerId === actorId) reached.add(targetId);
      else if (t.controllerId === opponentId) routes.push({ sourceId, targetId, type });
    }
  }
  const front = war.fronts.find(f => f.actorId === actorId);
  const priority = (id: TerritoryId) => front?.targetId === id ? 0 : own.includes(id) ? 1 : 2;
  return routes.sort((a, b) => priority(a.targetId) - priority(b.targetId) ||
    Number(a.type === 'sea') - Number(b.type === 'sea') ||
    numeric(a.targetId) - numeric(b.targetId) || numeric(a.sourceId) - numeric(b.sourceId));
}

export const stallDays = 112;
export const durationDays = 182;
export const stopReasons: readonly StopReason[] = [
  'eligibility_lost', 'no_owned_base', 'military_depleted', 'stability_limit', 'fatigue_limit',
  'no_access', 'stalemate', 'duration_limit',
];

export function individualStops(country: Country, stats: CountryStats, hasBase: boolean) {
  const causes: StopReason[] = [];
  if (country.status !== 'active' || country.participation !== 'eligible' || !approvedCountries.has(country.id) ||
      !stats.populationMilli || !stats.economyMilli || stats.militaryMilli === null) causes.push('eligibility_lost');
  if (!hasBase) causes.push('no_owned_base');
  if (stats.militaryMilli === 0) causes.push('military_depleted');
  if (stats.stability <= 25) causes.push('stability_limit');
  if (stats.warFatigue >= 80) causes.push('fatigue_limit');
  return causes;
}

export function stopDecision(war: WarRecord, tick: number, countries: ReadonlyMap<CountryId, Country>,
  stats: ReadonlyMap<CountryId, CountryStats>, territories: Territories): Stop | null {
  const { attackerId, defenderId, startingTerritories } = war;
  const causes = (id: CountryId, ids: readonly TerritoryId[]) =>
    individualStops(countries.get(id)!, stats.get(id)!, hasRoot(ids, id, territories));
  const a = causes(attackerId, startingTerritories.attacker);
  const b = causes(defenderId, startingTerritories.defender);
  const stopReason = stopReasons.find(reason => a.includes(reason) || b.includes(reason));
  if (stopReason) {
    return { stopReason, outcomeHint: a.length && b.length ? 'mutual_exhaustion' :
      a.length ? 'defender_advantage' : 'attacker_advantage' };
  }
  if (!battleRoutes(war, attackerId, territories).length && !battleRoutes(war, defenderId, territories).length) {
    return { stopReason: 'no_access', outcomeHint: 'undetermined' };
  }
  if (tick - war.lastCaptureTick >= stallDays) return { stopReason: 'stalemate', outcomeHint: 'undetermined' };
  if (tick - war.startedTick >= durationDays) return { stopReason: 'duration_limit', outcomeHint: 'undetermined' };
  return null;
}

function awaitPeace(war: WarRecord, tick: number, stop: Stop): WarRecord {
  return { ...war, ...stop, status: 'awaitingPeace', awaitingSinceTick: tick, nextBattleTick: null, fronts: [] };
}

export function winBpsFor(actor: CountryStats, opponent: CountryStats, type: AccessType) {
  if (!actor.militaryMilli || !opponent.militaryMilli) throw new Error('Missing battle strength');
  return Math.max(1000, Math.min(9000, powerShare(actor, opponent, type, 1_000_000n)));
}

function afterLoss(milli: number, carry: number, bps: bigint, limit: number) {
  const exact = BigInt(milli) * BigInt(carryScale) + BigInt(carry);
  return split(exact - halfUp(exact * bps, 10_000n), limit);
}

export function battleCost(stats: CountryStats, won: boolean): CountryStats {
  validateValues(stats, 'enabled');
  if (!stats.economyMilli || !stats.militaryMilli) throw new Error('Missing battle quantities');
  const economy = afterLoss(stats.economyMilli, stats.economyCarry!, 10n, limits.economy);
  const military = afterLoss(stats.militaryMilli, stats.militaryCarry!, won ? 100n : 300n, limits.military);
  const next = {
    ...stats, economyMilli: economy.milli, economyCarry: economy.carry,
    militaryMilli: military.milli, militaryCarry: military.carry,
    stability: Math.max(0, stats.stability - (won ? 1 : 2)),
    warFatigue: Math.min(100, stats.warFatigue + (won ? 2 : 4)),
  };
  validateValues(next, 'enabled');
  return Object.freeze(next);
}

export function progressAfter(before: number, won: boolean) {
  return won ? Math.min(100, before + 25) : Math.max(0, before - 15);
}

function battle(war: WarRecord, tick: number, territories: Territories,
  stats: ReadonlyMap<CountryId, CountryStats>, draw: number) {
  const { attackerId, defenderId } = war;
  let [actorId, opponentId] = war.battleCount % 2 === 0
    ? [attackerId, defenderId] as const : [defenderId, attackerId] as const;
  let route = battleRoutes(war, actorId, territories)[0];
  if (!route) {
    [actorId, opponentId] = [opponentId, actorId];
    route = battleRoutes(war, actorId, territories)[0];
  }
  if (!route) throw new Error('Missing battle route');
  const { type: accessType, targetId } = route;
  const winBps = winBpsFor(stats.get(actorId)!, stats.get(opponentId)!, accessType);
  const won = draw < winBps;
  const winnerId = won ? actorId : opponentId;
  const before = war.fronts.find(f => f.actorId === actorId && f.targetId === targetId)?.progress ?? 0;
  const after = progressAfter(before, won);
  const fronts = war.fronts.filter(f => f.actorId !== actorId);
  if (after > 0 && after < 100) fronts.push({ actorId, targetId, progress: after });
  fronts.sort((a, b) => numeric(a.actorId) - numeric(b.actorId));
  let occupations = war.occupations;
  let changed: Territory | undefined;
  if (after === 100) {
    changed = Object.freeze({ ...territories.get(targetId)!, controllerId: actorId });
    const updated = occupations.filter(o => o.territoryId !== targetId);
    if (changed.ownerId !== actorId) updated.push({ territoryId: targetId, controllerId: actorId, changedTick: tick });
    occupations = updated.sort((a, b) => numeric(a.territoryId) - numeric(b.territoryId));
  }
  const record: WarRecord = {
    ...war, battleCount: war.battleCount + 1, nextBattleTick: tick + 7,
    attackerWins: war.attackerWins + Number(attackerId === winnerId),
    defenderWins: war.defenderWins + Number(defenderId === winnerId),
    lastBattle: { tick, actorId, opponentId, targetId, accessType, winBps, winnerId,
      progressBefore: before, progressAfter: after },
    lastCaptureTick: changed ? tick : war.lastCaptureTick, fronts, occupations,
  };
  return { record, winnerId, changed };
}

// Only the temporary RNG advances between battles. Country and territory edits
// are applied together before checking either side's remaining routes.
export function resolveBattles(state: SimulationState, metrics?: WarMetrics): SimulationState {
  const { war, tickCount: tick } = state;
  if (war.mode === 'disabled' || !war.wars.some(w => w.status === 'active')) return state;
  const active = war.wars.filter(w => w.status === 'active').sort((a, b) => numeric(a.id) - numeric(b.id));
  const countries = new Map(state.world.countries.map(c => [c.id, c]));
  const stats = new Map(state.countryStats.map(s => [s.countryId, s]));
  const territories = new Map(state.world.territories.map(t => [t.id, t]));
  const updates = new Map<WarRecord['id'], WarRecord>();
  const costs = new Map<CountryId, CountryStats>();
  const changes = new Map<TerritoryId, Territory>();
  let { rng } = state;
  for (const w of active) {
    const stop = stopDecision(w, tick, countries, stats, territories);
    if (stop) {
      updates.set(w.id, awaitPeace(w, tick, stop));
      continue;
    }
    if (w.nextBattleTick === null || w.nextBattleTick < tick) throw new Error('Invalid battle schedule');
    if (w.nextBattleTick !== tick) continue;
    const roll = nextRandom(rng);
    rng = roll.rng;
    const { record, winnerId, changed } = battle(w, tick, territories, stats, Math.floor(roll.value * 10_000));
    updates.set(w.id, record);
    for (const id of [w.attackerId, w.defenderId]) {
      if (costs.has(id)) throw new Error('Overlapping battle costs');
      costs.set(id, battleCost(stats.get(id)!, id === winnerId));
    }
    if (changed) {
      if (changes.has(changed.id)) throw new Error('Overlapping control changes');
      changes.set(changed.id, changed);
      if (metrics) {
        if (changed.ownerId === changed.controllerId) metrics.recaptures++;
        else metrics.captures++;
      }
    }
    if (metrics) { metrics.draws++; metrics.battles++; }
  }
  if (!updates.size) return state;
  for (const [id, row] of costs) stats.set(id, row);
  for (const [id, row] of changes) territories.set(id, row);
  for (const [id, record] of updates) {
    if (record.status !== 'active') continue;
    let next = record;
    if (record.lastCaptureTick === tick) {
      const fronts = record.fronts.filter(f =>
        battleRoutes(record, f.actorId, territories).some(r => r.targetId === f.targetId));
      next = { ...record, fronts };
    }
    const stop = stopDecision(next, tick, countries, stats, territories);
    updates.set(id, stop ? awaitPeace(next, tick, stop) : next);
  }
  let world = state.world;
  if (changes.size) {
    const rows = world.territories.map(t => changes.get(t.id) ?? t);
    Object.freeze(rows);
    world = Object.freeze({ ...world, territories: rows });
  }
  const countryStats = costs.size ? Object.freeze(state.countryStats.map(s => costs.get(s.countryId) ?? s)) : state.countryStats;
  return { ...state, world, countryStats, rng, war: { ...war, wars: war.wars.map(w => updates.get(w.id) ?? w) } };
}
