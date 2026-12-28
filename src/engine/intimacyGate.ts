import { Entity, GameStateSnapshot } from '../types/game';
import {
  checkPairingCompatibility,
  evaluateMonogamyStatus,
  validateAdultAge,
} from './lifeProfile';
import { getExistingRomanticPartnerIds } from './relationships';

export interface IntimacyGateChecks {
  isSliceOfLife: boolean;
  explicitModeEnabled: boolean;
  playerAdult: boolean;
  npcAdult: boolean;
  pairingCompatible: boolean;
  tier3Plus: boolean;
  notTense: boolean;
  notPlatonic: boolean;
  notArchived: boolean;
  monogamyClear: boolean;
}

export interface IntimacyGateResult {
  allowed: boolean;
  checks: IntimacyGateChecks;
  reasons: string[];
}

/** Reserved flag namespace blocked from LLM `set_flag` writes (NFKC & zero-width hardened). */
export function isReservedSysFlag(flag: string): boolean {
  return flag
    .normalize('NFKC')
    .replace(/[\u200b-\u200d\u2060\ufeff]/g, '')
    .trim()
    .toLowerCase()
    .startsWith('sys_');
}

/**
 * Pure derived Stage 7 gate computed strictly from the pre-turn snapshot.
 * Never stored on state and never op-writable.
 */
export function canBeIntimate(
  npc: Entity | undefined | null,
  preTurnState: GameStateSnapshot,
): IntimacyGateResult {
  const isSliceOfLife = (preTurnState.gameMode ?? 'rpg') === 'slice_of_life' && Boolean(preTurnState.lifeSim);
  const config = preTurnState.lifeSim?.config;
  const explicitModeEnabled = isSliceOfLife && config?.contentMode === 'explicit';

  const player = preTurnState.partyIds
    .map((id) => preTurnState.entities[id])
    .find((e) => e?.isPlayer);

  const playerAgeVal = player?.lifeProfile?.age ?? player?.age;
  const npcAgeVal = npc?.lifeProfile?.age ?? npc?.age;
  const playerAdult = Boolean(player && validateAdultAge(playerAgeVal).ok);
  const npcAdult = Boolean(npc && !npc.isPlayer && validateAdultAge(npcAgeVal).ok);

  const pairing =
    player?.lifeProfile && npc?.lifeProfile && config
      ? checkPairingCompatibility(player.lifeProfile, npc.lifeProfile, config)
      : { compatible: false, romanticAllowed: false, qppAllowed: false, reason: 'missing_profile' };
  const pairingCompatible = Boolean(pairing.romanticAllowed);

  const rel = npc?.relationship;
  const tier3Plus = Boolean(rel && rel.tier >= 3);
  const notTense = Boolean(rel && rel.status !== 'tense');
  const notPlatonic = Boolean(rel && rel.status !== 'platonic');
  const notArchived = Boolean(rel && !rel.archived);

  const existingPartners = getExistingRomanticPartnerIds(preTurnState.entities);
  const monogamy =
    npc && config
      ? evaluateMonogamyStatus(existingPartners, npc.id, config.relationshipModel)
      : { clear: false, conflictPartnerIds: [] };
  const monogamyClear = monogamy.clear;

  const checks: IntimacyGateChecks = {
    isSliceOfLife,
    explicitModeEnabled,
    playerAdult,
    npcAdult,
    pairingCompatible,
    tier3Plus,
    notTense,
    notPlatonic,
    notArchived,
    monogamyClear,
  };

  const reasons: string[] = [];
  if (!isSliceOfLife) reasons.push('not_slice_of_life');
  if (!explicitModeEnabled) reasons.push('content_mode_not_explicit');
  if (!playerAdult) reasons.push('player_not_adult_18_plus');
  if (!npcAdult) reasons.push('npc_not_adult_18_plus');
  if (!pairingCompatible) reasons.push(`pairing_incompatible:${pairing.reason}`);
  if (!tier3Plus) reasons.push('bond_below_tier_3');
  if (!notTense) reasons.push('status_tense');
  if (!notPlatonic) reasons.push('status_platonic');
  if (!notArchived) reasons.push('npc_archived');
  if (!monogamyClear) reasons.push('monogamy_conflict');

  return {
    allowed: reasons.length === 0,
    checks,
    reasons,
  };
}

/** Multi-partner gate: every participant must independently pass `canBeIntimate`, and monogamous worlds forbid group scenes. */
export function canGroupBeIntimate(
  partnerIds: string[],
  preTurnState: GameStateSnapshot,
): { allowed: boolean; results: Record<string, IntimacyGateResult>; blockedReasons: string[] } {
  const uniqueIds = Array.from(new Set(partnerIds.filter(Boolean)));
  const results: Record<string, IntimacyGateResult> = {};
  const blockedReasons: string[] = [];

  if (uniqueIds.length === 0) {
    return { allowed: false, results, blockedReasons: ['no_partners'] };
  }

  if (
    preTurnState.lifeSim?.config.relationshipModel === 'monogamous' &&
    uniqueIds.length > 1
  ) {
    blockedReasons.push('monogamy_group_disallowed');
  }

  for (const id of uniqueIds) {
    const npc = preTurnState.entities[id];
    const res = canBeIntimate(npc, preTurnState);
    results[id] = res;
    if (!res.allowed) {
      blockedReasons.push(`${id}:${res.reasons.join(',')}`);
    }
  }

  return {
    allowed: blockedReasons.length === 0,
    results,
    blockedReasons,
  };
}
