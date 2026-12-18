import type { CountryId, TerritoryId, WorldState } from '../../world/schema';
import type { CountryMind } from '../ai/weekly';
import { nextRandom } from '../random';
import type { SimulationState } from '../state';
import type { CountryStats } from '../stats';
import { neighbors, usableTerritory } from './access';
import { individualStops } from './battle';
import { halfUp, powerShare } from './math';
import { firstOffset, numeric, type AccessType, type ControlBaselineRow, type WarId,
  type WarMetrics, type WarRecord } from './types';

export function reviewDue(id: CountryId, tick: number, warStartTick: number) {
  return tick % 7 === 0 && tick >= warStartTick + 28 && (tick / 7) % 4 === (numeric(id) - 1) % 4;
}

// A saved war keeps its starting territory list after a capture. Only a new
// proposal additionally requires the owner to control the territory today.
export function startingBases(world: WorldState, baseline: readonly ControlBaselineRow[], requireControl = false) {
  const initial = new Map(baseline.map(row => [row.territoryId, row]));
  const bases = new Map<CountryId, TerritoryId[]>();
  for (const t of world.territories) {
    const row = initial.get(t.id);
    const owner = t.ownerId;
    if (!owner || row?.ownerId !== owner || row.controllerId !== owner ||
        (requireControl && t.controllerId !== owner) || !usableTerritory(t)) continue;
    const ids = bases.get(owner);
    if (ids) ids.push(t.id);
    else bases.set(owner, [t.id]);
  }
  for (const ids of bases.values()) ids.sort((a, b) => numeric(a) - numeric(b));
  return bases;
}

export function scoreRoute(a: CountryStats, b: CountryStats, mind: CountryMind, type: AccessType) {
  const advantage = powerShare(a, b, type, 10_000n);
  const ea = BigInt(a.economyMilli!);
  const eb = BigInt(b.economyMilli!);
  const reward = Number(halfUp(100n * eb, ea + eb));
  const routeRisk = type === 'sea' ? 10 : 0;
  const risk = Math.min(100, Math.max(0, 100 - advantage + routeRisk));
  const { aggression, riskTolerance } = mind.profile;
  const bonus = mind.intent?.action === 'exploreExpansion' ? 5 : 0;
  const raw = 35 * advantage + 15 * reward + 20 * aggression + 10 * riskTolerance +
    10 * a.stability + 10 * (100 - a.warFatigue) - 100 * routeRisk + 100 * bonus;
  const score = Number(halfUp(BigInt(Math.min(10_000, Math.max(0, raw))), 100n));
  return { score, risk, acceptable: 2 * risk <= 70 + riskTolerance };
}

export function chanceBps(score: number) {
  return Math.min(400, Math.max(0, 25 * (score - 64)));
}

interface Proposal {
  attackerId: CountryId;
  defenderId: CountryId;
  score: number;
  risk: number;
}

interface Route extends Proposal {
  sourceId: TerritoryId;
  targetId: TerritoryId;
  type: AccessType;
  acceptable: boolean;
}

function byMerit(a: Proposal, b: Proposal) {
  return b.score - a.score || a.risk - b.risk;
}

function byRoute(a: Route, b: Route) {
  return byMerit(a, b) || Number(a.type === 'sea') - Number(b.type === 'sea') ||
    numeric(a.sourceId) - numeric(b.sourceId) || numeric(a.targetId) - numeric(b.targetId);
}

export function selectTarget(routes: readonly Route[]) {
  const best = new Map<CountryId, Route>();
  for (const route of routes) {
    if (!route.acceptable || route.score < 65) continue;
    const previous = best.get(route.defenderId);
    if (!previous || byRoute(route, previous) < 0) best.set(route.defenderId, route);
  }
  return [...best.values()].sort((a, b) => byMerit(a, b) || numeric(a.defenderId) - numeric(b.defenderId))[0];
}

// All existing slots were excluded before drawing. Reserve the two new slots
// together, without replaying a draw when another proposal gets there first.
export function resolveProposals(proposals: readonly Proposal[], active: number) {
  const accepted: Proposal[] = [];
  const taken = new Set<CountryId>();
  const ordered = [...proposals].sort((a, b) => byMerit(a, b) || numeric(a.attackerId) - numeric(b.attackerId) ||
    numeric(a.defenderId) - numeric(b.defenderId));
  for (const proposal of ordered) {
    if (accepted.length >= 2 || active + accepted.length >= 12) break;
    const { attackerId, defenderId } = proposal;
    if (taken.has(attackerId) || taken.has(defenderId)) continue;
    taken.add(attackerId);
    taken.add(defenderId);
    accepted.push(proposal);
  }
  return accepted;
}

export function reviewWars(state: SimulationState, metrics?: WarMetrics): SimulationState {
  const { war, world, tickCount: tick, ai, countryStats } = state;
  if (war.mode !== 'enabled' || tick % 7 !== 0 || tick < war.warStartTick + 28) return state;
  const active = war.wars.filter(w => w.status === 'active').length;
  if (active >= 12 || war.wars.length >= 72) return state;

  const busy = new Set(war.wars.flatMap(w => [w.attackerId, w.defenderId]));
  const bases = startingBases(world, war.controlBaseline, true);
  const stats = new Map(countryStats.map(row => [row.countryId, row]));
  const owners = new Map<TerritoryId, CountryId>();
  // This one snapshot excludes occupied slots and either side's individual
  // stop conditions before even considering a route.
  for (const country of world.countries) {
    const ids = bases.get(country.id);
    if (!ids) continue;
    if (busy.has(country.id) || individualStops(country, stats.get(country.id)!, true).length) {
      bases.delete(country.id);
      continue;
    }
    for (const id of ids) owners.set(id, country.id);
  }

  let rng = state.rng;
  const proposals: Proposal[] = [];
  const scheduled = ai.records.filter(mind => reviewDue(mind.countryId, tick, war.warStartTick))
    .sort((a, b) => numeric(a.countryId) - numeric(b.countryId));
  for (const mind of scheduled) {
    const attackerId = mind.countryId;
    const sources = bases.get(attackerId);
    if (!sources) continue;
    if (metrics) metrics.reviews++;
    const attacker = stats.get(attackerId)!;
    if (mind.goal !== 'expansion' || attacker.stability < 60 || attacker.warFatigue >= 50) continue;
    const routes: Route[] = [];
    for (const sourceId of sources) {
      for (const { targetId, type } of neighbors(sourceId)) {
        const defenderId = owners.get(targetId);
        if (!defenderId || defenderId === attackerId) continue;
        const score = scoreRoute(attacker, stats.get(defenderId)!, mind, type);
        routes.push({ attackerId, defenderId, sourceId, targetId, type, ...score });
      }
    }
    const target = selectTarget(routes);
    if (!target) continue;
    const draw = nextRandom(rng);
    rng = draw.rng;
    if (metrics) {
      metrics.attempts++;
      metrics.draws++;
    }
    if (Math.floor(draw.value * 10_000) < chanceBps(target.score)) proposals.push(target);
  }

  const accepted = resolveProposals(proposals, active);
  if (metrics) {
    metrics.proposals += proposals.length;
    metrics.accepted += accepted.length;
    metrics.rejected += proposals.length - accepted.length;
  }
  if (!accepted.length) return rng === state.rng ? state : { ...state, rng };

  const additions = accepted.map(({ attackerId, defenderId }, i): WarRecord => {
    const id: WarId = `w-${war.nextWarId + i}`;
    return {
      id, attackerId, defenderId, startedTick: tick, startedDate: state.currentDate, status: 'active',
      startingTerritories: { attacker: bases.get(attackerId)!, defender: bases.get(defenderId)! },
      nextBattleTick: tick + firstOffset(id), battleCount: 0, attackerWins: 0, defenderWins: 0,
      lastCaptureTick: tick, fronts: [], occupations: [], lastBattle: null,
      awaitingSinceTick: null, stopReason: null, outcomeHint: null,
    };
  });
  return { ...state, rng, war: { ...war, nextWarId: war.nextWarId + additions.length, wars: [...war.wars, ...additions] } };
}
