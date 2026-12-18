import type { CountryId, TerritoryId } from '../../world/schema';

export type WarId = `w-${number}`;
export type AccessType = 'land' | 'sea';
export type StopReason = 'eligibility_lost' | 'no_owned_base' | 'military_depleted' |
  'stability_limit' | 'fatigue_limit' | 'no_access' | 'stalemate' | 'duration_limit';
export type OutcomeHint = 'attacker_advantage' | 'defender_advantage' | 'mutual_exhaustion' | 'undetermined';

export interface ControlBaselineRow {
  territoryId: TerritoryId;
  ownerId: CountryId | null;
  controllerId: CountryId | null;
}

export interface Front {
  actorId: CountryId;
  targetId: TerritoryId;
  progress: number;
}

export interface Occupation {
  territoryId: TerritoryId;
  controllerId: CountryId;
  changedTick: number;
}

export interface WarRecord {
  id: WarId;
  attackerId: CountryId;
  defenderId: CountryId;
  startedTick: number;
  startedDate: string;
  status: 'active' | 'awaitingPeace';
  startingTerritories: { attacker: TerritoryId[]; defender: TerritoryId[] };
  nextBattleTick: number | null;
  battleCount: number;
  attackerWins: number;
  defenderWins: number;
  lastCaptureTick: number;
  fronts: Front[];
  occupations: Occupation[];
  lastBattle: {
    tick: number;
    actorId: CountryId;
    opponentId: CountryId;
    targetId: TerritoryId;
    accessType: AccessType;
    winBps: number;
    winnerId: CountryId;
    progressBefore: number;
    progressAfter: number;
  } | null;
  awaitingSinceTick: number | null;
  stopReason: StopReason | null;
  outcomeHint: OutcomeHint | null;
}

interface Base {
  version: 'war-v1';
  warStartTick: number;
  controlBaseline: ControlBaselineRow[];
}

export interface EnabledWarState extends Base {
  mode: 'enabled';
  accessDataVersion: 'dev010-access-2026-12-15-r1';
  accessDataSha256: string;
  nextWarId: number;
  wars: WarRecord[];
}

export interface DisabledWarState extends Base {
  mode: 'disabled';
  reason: 'incompatible_world_identity';
}

export type WarState = EnabledWarState | DisabledWarState;

// Per-step observations only. Never serialized or used to make decisions.
export interface WarMetrics {
  reviews: number;
  attempts: number;
  proposals: number;
  accepted: number;
  rejected: number;
  battles: number;
  captures: number;
  recaptures: number;
  draws: number;
  battleMs: number;
  warMs: number;
}

export function numeric(id: string) {
  return Number(id.slice(2));
}

export function firstOffset(id: WarId) {
  return 7 + (numeric(id) - 1) % 7;
}
