import type { CountryId, Territory, TerritoryId, WorldState } from '../../world/schema';
import { elapsedDays } from '../calendar';
import type { CountryStats } from '../stats';
import { accessDataSha256, accessDataVersion, approvedCountries, matchesAccessIdentity, neighbors } from './access';
import { battleRoutes, durationDays, progressAfter, stallDays, stopDecision, stopReasons } from './battle';
import { reviewDue, startingBases } from './proposals';
import { firstOffset, numeric, type WarRecord, type WarState } from './types';

function check(ok: boolean, message: string): asserts ok {
  if (!ok) throw new Error('Invalid war ' + message);
}

function fields(value: unknown, names: string[]) {
  check(value !== null && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).length === names.length && names.every(key => Object.hasOwn(value, key)), 'fields');
}

function integer(n: number | null, low: number, high: number): n is number {
  return n !== null && Number.isSafeInteger(n) && low <= n && n <= high;
}

function byId(a: string, b: string) {
  return numeric(a) - numeric(b);
}

function readSide(ids: readonly TerritoryId[], bases: readonly TerritoryId[] | undefined) {
  check(Array.isArray(ids) && ids.length > 0 && ids.length === bases?.length, 'starting territories');
  const sorted = [...ids].sort(byId);
  check(sorted.every((id, i) => id === bases[i]), 'starting territory ownership');
  return sorted;
}

const recordFields = ['id', 'attackerId', 'defenderId', 'startedTick', 'startedDate', 'status',
  'startingTerritories', 'nextBattleTick', 'battleCount', 'attackerWins', 'defenderWins',
  'lastCaptureTick', 'fronts', 'occupations', 'lastBattle', 'awaitingSinceTick', 'stopReason', 'outcomeHint'];

function checkSchedule(w: WarRecord, tick: number) {
  const { startedTick, battleCount, lastBattle, lastCaptureTick, awaitingSinceTick, stopReason, outcomeHint } = w;
  const first = startedTick + firstOffset(w.id);
  const durationLimit = startedTick + durationDays;
  const stallLimit = lastCaptureTick + stallDays;
  check(integer(battleCount, 0, Math.floor((durationDays - firstOffset(w.id) - 1) / 7) + 1) && integer(w.attackerWins, 0, battleCount) &&
    integer(w.defenderWins, 0, battleCount) && w.attackerWins + w.defenderWins === battleCount, 'battle counters');
  const next = first + battleCount * 7;
  const last = next - 7;
  const fought = (t: number) => integer(t, first, last) && (t - first) % 7 === 0;
  check(lastCaptureTick === startedTick || fought(lastCaptureTick), 'capture date');
  if (battleCount === 0) {
    check(lastBattle === null && w.fronts.length === 0, 'initial battle');
  } else {
    check(lastBattle !== null && lastBattle.tick === last && last <= tick &&
      last < Math.min(durationLimit, stallLimit), 'last battle date');
  }

  if (w.status === 'active') {
    check(w.nextBattleTick === next && next > tick && awaitingSinceTick === null &&
      stopReason === null && outcomeHint === null, 'active schedule');
  } else {
    // An individual limit can stop combat before or after a scheduled battle.
    // Do not infer historical exhaustion from stats after subsequent growth.
    check(w.status === 'awaitingPeace' && w.nextBattleTick === null && w.fronts.length === 0 &&
      integer(awaitingSinceTick, startedTick, Math.min(tick, durationLimit, stallLimit, next)) &&
      (lastBattle === null || lastBattle.tick <= awaitingSinceTick), 'awaiting schedule');
    if (stopReason === 'stalemate' || stopReason === 'duration_limit' || stopReason === 'no_access') {
      check(outcomeHint === 'undetermined', 'global outcome');
      if (stopReason !== 'no_access') {
        check(lastBattle?.tick !== awaitingSinceTick && (stopReason === 'stalemate'
          ? awaitingSinceTick === stallLimit
          : awaitingSinceTick === durationLimit && durationLimit < stallLimit), 'time limit');
      }
    } else {
      check(stopReason !== null && stopReasons.includes(stopReason) && outcomeHint !== null &&
        ['mutual_exhaustion', 'attacker_advantage', 'defender_advantage'].includes(outcomeHint), 'individual stop');
    }
  }
  return fought;
}

type TerritoryMap = ReadonlyMap<TerritoryId, Territory>;

function checkLastBattle(w: WarRecord, areas: ReadonlySet<TerritoryId>, territories: TerritoryMap) {
  const b = w.lastBattle;
  if (b === null) return;
  fields(b, ['tick', 'actorId', 'opponentId', 'targetId', 'accessType', 'winBps',
    'winnerId', 'progressBefore', 'progressAfter']);
  const won = b.actorId === b.winnerId;
  check(((b.actorId === w.attackerId && b.opponentId === w.defenderId) ||
    (b.actorId === w.defenderId && b.opponentId === w.attackerId)) &&
    (won || b.winnerId === b.opponentId) && (b.winnerId === w.attackerId ? w.attackerWins : w.defenderWins) > 0 &&
    areas.has(b.targetId) && integer(b.winBps, 1000, 9000) && integer(b.progressBefore, 0, 99) &&
    (w.battleCount > 1 || b.progressBefore === 0) &&
    b.progressAfter === progressAfter(b.progressBefore, won), 'last battle');

  // The last target was controlled by the opponent just before the battle.
  // Reconstruct only that control change to verify access, never replay its roll.
  const target = territories.get(b.targetId)!;
  const captured = b.progressAfter === 100;
  check(captured === (w.lastCaptureTick === b.tick) &&
    target.controllerId === (captured ? b.actorId : b.opponentId), 'last target control');
  const before = captured ? new Map(territories).set(target.id, { ...target, controllerId: b.opponentId }) : territories;
  const preferred = w.battleCount % 2 === 1 ? w.attackerId : w.defenderId;
  check(b.actorId === preferred || battleRoutes(w, preferred, before).length === 0, 'last battle actor');
  const routes = battleRoutes(w, b.actorId, before);
  check(routes.some(r => r.targetId === b.targetId && r.type === b.accessType), 'last battle route');
  if (w.status === 'active') {
    const front = w.fronts.find(f => f.actorId === b.actorId);
    check(b.progressAfter === 0 || captured ? !front :
      front?.targetId === b.targetId && front.progress === b.progressAfter, 'last battle front');
  }
}

function checkControl(w: WarRecord, tick: number, territories: TerritoryMap, changed: Set<TerritoryId>) {
  check(Array.isArray(w.fronts) && Array.isArray(w.occupations), 'fronts or occupations');
  const fought = checkSchedule(w, tick);
  const { attacker, defender } = w.startingTerritories;
  const areas = new Set([...attacker, ...defender]);
  check(attacker.some(id => neighbors(id).some(n => defender.includes(n.targetId))), 'starting route');
  const captureDays = new Set<number>();
  for (const o of w.occupations) {
    fields(o, ['territoryId', 'controllerId', 'changedTick']);
    const { territoryId, controllerId, changedTick } = o;
    const t = territories.get(territoryId);
    check(areas.has(territoryId) && !changed.has(territoryId) && t?.controllerId === controllerId &&
      controllerId === (t.ownerId === w.attackerId ? w.defenderId : w.attackerId) &&
      fought(changedTick) && changedTick <= w.lastCaptureTick && !captureDays.has(changedTick) &&
      (changedTick === w.lastBattle?.tick) === (territoryId === w.lastBattle?.targetId && w.lastBattle.progressAfter === 100), 'occupation');
    changed.add(territoryId);
    captureDays.add(changedTick);
  }
  const actors = new Set<CountryId>();
  for (const f of w.fronts) {
    fields(f, ['actorId', 'targetId', 'progress']);
    check((f.actorId === w.attackerId || f.actorId === w.defenderId) && !actors.has(f.actorId) &&
      integer(f.progress, 1, 99) && battleRoutes(w, f.actorId, territories).some(r => r.targetId === f.targetId), 'front');
    actors.add(f.actorId);
  }
  checkLastBattle(w, areas, territories);
}

// Constant-time checks also apply when a day produces no new war records.
export function checkWarHeader(war: WarState, tick: number, territories: number) {
  check(war?.version === 'war-v1' && integer(war.warStartTick, 0, tick), 'version or start');
  check(Array.isArray(war.controlBaseline) && war.controlBaseline.length === territories, 'baseline length');
  if (war.mode === 'disabled') {
    check(war.reason === 'incompatible_world_identity', 'disabled reason');
  } else {
    check(war.mode === 'enabled' && war.accessDataVersion === accessDataVersion &&
      war.accessDataSha256 === accessDataSha256 && Array.isArray(war.wars) &&
      war.wars.length <= 72 && war.nextWarId === war.wars.length + 1, 'enabled state');
  }
}

// The world and its statistics have already passed their own decoders. Check
// saved control relative to this world's baseline, including pre-existing disputes.
export function readWar(value: unknown, world: WorldState, stats: readonly CountryStats[],
  startDate: string, tick: number): WarState {
  const war = value as WarState;
  checkWarHeader(war, tick, world.territories.length);
  const common = ['version', 'mode', 'warStartTick', 'controlBaseline'];
  const compatible = matchesAccessIdentity(world);
  const countries = new Map(world.countries.map(c => [c.id, c]));
  const territories = new Map(world.territories.map(t => [t.id, t]));
  const seen = new Set<TerritoryId>();
  for (const row of war.controlBaseline) {
    fields(row, ['territoryId', 'ownerId', 'controllerId']);
    const territory = territories.get(row.territoryId);
    check(!seen.has(row.territoryId) && !!territory && territory.ownerId === row.ownerId &&
      (row.controllerId === null || countries.has(row.controllerId)) &&
      (war.mode !== 'disabled' || territory.controllerId === row.controllerId), 'baseline');
    seen.add(row.territoryId);
  }
  const controlBaseline = [...war.controlBaseline].sort((a, b) => byId(a.territoryId, b.territoryId));
  const changed = new Set<TerritoryId>();

  if (war.mode === 'disabled') {
    fields(war, [...common, 'reason']);
    check(!compatible &&
      stats.every(row => row.stability === 70 && row.warFatigue === 0), 'disabled state');
    return { ...war, controlBaseline };
  }

  fields(war, [...common, 'accessDataVersion', 'accessDataSha256', 'nextWarId', 'wars']);
  check(compatible, 'enabled identity');
  const records = [...war.wars].sort((a, b) => byId(a.id, b.id));
  const slots = new Set<CountryId>();
  const byCountry = new Map(stats.map(s => [s.countryId, s]));
  const bases = startingBases(world, controlBaseline);
  let active = 0;
  const wars = records.map((w, i) => {
    fields(w, recordFields);
    const { id, startedTick, attackerId, defenderId } = w;
    check(id === 'w-' + (i + 1) && integer(startedTick, records[i - 1]?.startedTick ?? 0, tick) &&
      records[i - 2]?.startedTick !== startedTick && reviewDue(attackerId, startedTick, war.warStartTick) &&
      elapsedDays(startDate, w.startedDate) === startedTick, 'ID, order or start date');
    for (const side of [attackerId, defenderId]) {
      check(countries.has(side) && approvedCountries.has(side) && !slots.has(side), 'participant slot');
      slots.add(side);
    }
    fields(w.startingTerritories, ['attacker', 'defender']);
    const attacker = readSide(w.startingTerritories.attacker, bases.get(attackerId));
    const defender = readSide(w.startingTerritories.defender, bases.get(defenderId));
    checkControl(w, tick, territories, changed);
    if (w.status === 'active') {
      active++;
      check(active <= 12 && !stopDecision(w, tick, countries, byCountry, territories), 'active status');
    }
    return {
      ...w, startingTerritories: { attacker, defender },
      fronts: [...w.fronts].sort((a, b) => byId(a.actorId, b.actorId)),
      occupations: [...w.occupations].sort((a, b) => byId(a.territoryId, b.territoryId)),
    };
  });
  for (const row of controlBaseline) {
    check(changed.has(row.territoryId) || territories.get(row.territoryId)!.controllerId === row.controllerId,
      'unrecorded control change');
  }
  return { ...war, controlBaseline, wars };
}
