import { GameStateSnapshot } from '../types/game';
import { LifeEventDef, StampKey, WeeklyStampCardState } from '../types/lifeSim';
import { computeCondition } from './lifeClock';
import { addLifeStatXp, getWeekNumber } from './jobs';
import {
  advanceReadyTier,
  applyBondDelta,
  createInitialRelationship,
  getTier5KeepsakeAndTitle,
  isNpcBirthday,
} from './relationships';

export const STAMP_META: Record<StampKey, { label: string; hint: string }> = {
  work_shift: { label: 'Work 1 shift', hint: 'Take a walk-in or scheduled job.' },
  train_study: { label: 'Train / study', hint: 'Grow any Life Stat.' },
  gift_friend: { label: 'Give a gift', hint: 'Bring something from your tote.' },
  advise_talk: { label: 'Daily Advise', hint: 'Check in with a resident.' },
  visit_errand: { label: 'Errand / Event', hint: 'Finish an errand or event scene.' },
};

export const STAMP_KEYS: readonly StampKey[] = [
  'work_shift',
  'train_study',
  'gift_friend',
  'advise_talk',
  'visit_errand',
];

export const STAMP_REWARD_GOLD = 60;
export const STAMP_REWARD_MOOD = 15;
export const STAMP_REWARD_XP = 25;

export function createInitialStampCard(weekNumber = 1): WeeklyStampCardState {
  return {
    weekNumber,
    stamps: {
      work_shift: false,
      train_study: false,
      gift_friend: false,
      advise_talk: false,
      visit_errand: false,
    },
    rewardClaimed: false,
  };
}

export function ensureStampCard(state: Pick<GameStateSnapshot, 'lifeSim'>): WeeklyStampCardState {
  const weekNumber = getWeekNumber(state.lifeSim?.day ?? 1);
  const existing = state.lifeSim?.stampCard;
  if (!existing || existing.weekNumber !== weekNumber) {
    return createInitialStampCard(weekNumber);
  }
  return {
    weekNumber: existing.weekNumber,
    stamps: { ...existing.stamps },
    rewardClaimed: Boolean(existing.rewardClaimed),
  };
}

export function markStamp(state: GameStateSnapshot, key: StampKey): GameStateSnapshot {
  const life = state.lifeSim;
  if (!life) return state;
  const card = ensureStampCard(state);
  if (card.stamps[key]) return state;
  return {
    ...state,
    lifeSim: {
      ...life,
      stampCard: {
        ...card,
        stamps: {
          ...card.stamps,
          [key]: true,
        },
      },
    },
  };
}

export function getStampCount(card: WeeklyStampCardState): number {
  return STAMP_KEYS.filter((k) => card.stamps[k]).length;
}

export function claimWeeklyStampReward(
  state: GameStateSnapshot,
): { ok: boolean; state: GameStateSnapshot; message: string } {
  const life = state.lifeSim;
  if (!life) return { ok: false, state, message: 'No Slice of Life state.' };
  const card = ensureStampCard(state);
  if (card.rewardClaimed) {
    return { ok: false, state, message: 'Weekly Stamp Card reward already claimed this week.' };
  }
  if (getStampCount(card) < STAMP_KEYS.length) {
    return { ok: false, state, message: `Complete all 5 weekly stamps first (${getStampCount(card)}/5).` };
  }
  let stats = addLifeStatXp(life.stats, 'charm', STAMP_REWARD_XP).stats;
  stats = addLifeStatXp(stats, 'empathy', STAMP_REWARD_XP).stats;
  const mood = Math.min(100, life.mood + STAMP_REWARD_MOOD);
  return {
    ok: true,
    state: {
      ...state,
      currencies: { ...state.currencies, gold: (state.currencies.gold ?? 0) + STAMP_REWARD_GOLD },
      lifeSim: {
        ...life,
        mood,
        condition: computeCondition(mood, life.energy, life.lateNightFatigue),
        stats,
        stampCard: { ...card, rewardClaimed: true },
      },
    },
    message: `Weekly Stamp Card complete! +${STAMP_REWARD_GOLD}¢, +${STAMP_REWARD_MOOD} Mood, +${STAMP_REWARD_XP} Charm & Empathy XP.`,
  };
}

export function getAvailableEventsForState(
  state: GameStateSnapshot,
  catalog: LifeEventDef[],
): LifeEventDef[] {
  const life = state.lifeSim;
  if (!life) return [];
  const completed = new Set(life.completedEventIds ?? []);
  const year = Math.floor((Math.max(1, life.day) - 1) / (life.config.seasonLength * 4)) + 1;
  return catalog.filter((ev) => {
    const completionKey = ev.kind === 'festival' || ev.kind === 'birthday' ? `${ev.id}_y${year}` : ev.id;
    if (completed.has(completionKey) || (ev.kind !== 'festival' && ev.kind !== 'birthday' && completed.has(ev.id))) {
      return false;
    }
    if (ev.kind === 'encounter') return false;
    if (ev.kind === 'festival') {
      return ev.season === life.season && ev.dayOfSeason === life.dayOfSeason;
    }
    if (ev.kind === 'birthday' && ev.entityId) {
      const npc = state.entities[ev.entityId];
      return Boolean(npc && isNpcBirthday(npc, life));
    }
    if (ev.kind === 'heart' && ev.entityId) {
      const npc = state.entities[ev.entityId];
      if (!npc || npc.isPlayer || !npc.relationship?.met || npc.relationship.archived) return false;
      const req = ev.requiredTier ?? 2;
      const rel = npc.relationship;
      // Eligible if already at required tier OR sitting READY to advance into required tier
      return rel.tier >= req || (rel.ready && rel.tier + 1 === req);
    }
    return false;
  });
}

export function getAvailableEventsAtCurrentVenue(
  state: GameStateSnapshot,
  catalog: LifeEventDef[],
): LifeEventDef[] {
  return getAvailableEventsForState(state, catalog).filter(
    (ev) => !ev.venueNodeId || ev.venueNodeId === state.currentNodeId,
  );
}

/** Deterministic occasional street encounter (ZZZ-style), max 1 per in-game day. */
export function rollStreetEncounter(
  state: GameStateSnapshot,
  venueNodeId: string,
  catalog: LifeEventDef[],
): LifeEventDef | null {
  const life = state.lifeSim;
  if (!life || life.lastEncounterDay === life.day) return null;
  const completed = new Set(life.completedEventIds ?? []);
  const pool = catalog.filter(
    (ev) => ev.kind === 'encounter' && !completed.has(ev.id) && (!ev.venueNodeId || ev.venueNodeId === venueNodeId),
  );
  if (pool.length === 0) return null;
  let hash = (Math.floor(state.rngSeed) ^ Math.imul(life.day, 0x9e3779b1)) >>> 0;
  for (let i = 0; i < venueNodeId.length; i += 1) {
    hash = Math.imul(hash ^ venueNodeId.charCodeAt(i), 0x85ebca6b) >>> 0;
  }
  hash = (hash ^ (hash >>> 15)) >>> 0;
  if (hash % 100 >= 32) return null; // ~32% chance on venue entry, max 1/day
  return pool[hash % pool.length];
}

export function resolveEventChoice(
  state: GameStateSnapshot,
  event: LifeEventDef,
  choiceId: string,
): { ok: boolean; state: GameStateSnapshot; message: string; pills: string[] } {
  const life = state.lifeSim;
  if (!life) return { ok: false, state, message: 'No Slice of Life state.', pills: [] };
  const choice = event.choices.find((c) => c.id === choiceId);
  if (!choice) return { ok: false, state, message: 'Event choice not found.', pills: [] };

  const year = Math.floor((Math.max(1, life.day) - 1) / (life.config.seasonLength * 4)) + 1;
  const completionKey = event.kind === 'festival' || event.kind === 'birthday' ? `${event.id}_y${year}` : event.id;
  const completedSet = new Set(life.completedEventIds ?? []);
  if (completedSet.has(completionKey) || (event.kind !== 'festival' && event.kind !== 'birthday' && completedSet.has(event.id))) {
    return { ok: false, state, message: `${event.title} has already been completed.`, pills: ['Completed'] };
  }
  if (choice.requiresFlag && !state.dialogueFlags.includes(choice.requiresFlag)) {
    return { ok: false, state, message: `Requirement not met for "${choice.label}".`, pills: ['Locked'] };
  }
  if (event.kind === 'heart' && event.entityId) {
    const npc = state.entities[event.entityId];
    const req = event.requiredTier ?? 2;
    const rel = npc?.relationship;
    if (!npc || !rel?.met || rel.archived || !(rel.tier >= req || (rel.ready && rel.tier + 1 === req))) {
      return { ok: false, state, message: `Reach Bond Tier ${req} with ${npc?.name ?? 'this resident'} first.`, pills: ['Tier Gate'] };
    }
  }

  if (choice.statCheck) {
    const level = life.stats[choice.statCheck.stat].level;
    if (level < choice.statCheck.minLevel) {
      return {
        ok: false,
        state,
        message: `Requires ${choice.statCheck.stat} Lv ${choice.statCheck.minLevel} (currently Lv ${level}).`,
        pills: ['Stat Gate'],
      };
    }
  }

  let nextEntities = { ...state.entities };
  let nextFlags = [...state.dialogueFlags];
  const pills: string[] = [event.kind === 'heart' ? 'Heart Event' : event.kind === 'festival' ? 'Festival' : 'Event'];

  if (choice.setsFlag && !choice.setsFlag.startsWith('sys_') && !nextFlags.includes(choice.setsFlag)) {
    nextFlags.push(choice.setsFlag);
  }

  let nextKeepsakes = [...(life.keepsakes ?? [])];
  let nextTitles = [...(life.earnedTitles ?? [])];
  let nextActiveTitle = life.activeTitle;
  const nextAlbum = [...(life.memoryAlbum ?? [])];

  if (event.entityId && nextEntities[event.entityId] && !nextEntities[event.entityId].isPlayer) {
    let npc = nextEntities[event.entityId];
    if (choice.advancesTier && npc.relationship?.ready) {
      const adv = advanceReadyTier(npc, life.day);
      if (adv.ok) {
        npc = adv.entity;
        pills.push(`Tier ${npc.relationship?.tier}`);
        if (npc.relationship?.tier === 5) {
          const ks = getTier5KeepsakeAndTitle(npc, npc.relationship.status);
          if (!nextKeepsakes.some((k) => k.id === ks.id)) {
            nextKeepsakes.push({ ...ks, entityId: npc.id, day: life.day, routeStatus: npc.relationship.status });
          }
          if (!nextTitles.includes(ks.titleUnlocked)) nextTitles.push(ks.titleUnlocked);
          nextActiveTitle = nextActiveTitle ?? ks.titleUnlocked;
          if (!nextAlbum.some((m) => m.id === `mem_t5_${npc.id}`)) {
            nextAlbum.push({
              id: `mem_t5_${npc.id}`,
              title: `Tier 5 · ${npc.name}`,
              day: life.day,
              season: life.season,
              venueNodeId: event.venueNodeId ?? state.currentNodeId,
              entityIds: [npc.id],
              summary: ks.description,
              kind: 'tier5',
            });
          }
          pills.push('Keepsake!');
        }
      }
    }
    if (choice.bondDelta) {
      const rel = npc.relationship ?? createInitialRelationship({ met: true });
      const bRes = applyBondDelta(rel, choice.bondDelta, {
        pace: life.config.bondPace,
        currentDay: life.day,
        source: 'milestone',
      });
      npc = {
        ...npc,
        relationship: {
          ...bRes.relationship,
          routeFlags: choice.setsFlag
            ? Array.from(new Set([...(bRes.relationship.routeFlags ?? []), choice.setsFlag]))
            : bRes.relationship.routeFlags,
        },
      };
      pills.push(`${bRes.appliedDelta >= 0 ? '+' : ''}${bRes.appliedDelta} Bond`);
    } else if (choice.setsFlag && npc.relationship) {
      npc = {
        ...npc,
        relationship: {
          ...npc.relationship,
          routeFlags: Array.from(new Set([...(npc.relationship.routeFlags ?? []), choice.setsFlag])),
        },
      };
    }
    nextEntities[event.entityId] = npc;
  }

  const mood = Math.max(0, Math.min(100, life.mood + (choice.moodDelta ?? 0)));
  const energy = Math.max(0, Math.min(life.maxEnergy, life.energy + (choice.energyDelta ?? 0)));
  const gold = Math.max(0, (state.currencies.gold ?? 0) + (choice.goldDelta ?? 0));
  if (choice.moodDelta) pills.push(`${choice.moodDelta >= 0 ? '+' : ''}${choice.moodDelta} Mood`);
  if (choice.energyDelta) pills.push(`${choice.energyDelta >= 0 ? '+' : ''}${choice.energyDelta} En`);
  if (choice.goldDelta) pills.push(`${choice.goldDelta >= 0 ? '+' : ''}${choice.goldDelta}¢`);

  const completedEventIds = Array.from(new Set([...(life.completedEventIds ?? []), completionKey]));
  const eventChoiceHistory = {
    ...(life.eventChoiceHistory ?? {}),
    [event.id]: choice.label,
  };
  if (event.kind === 'heart' || event.kind === 'festival') {
    const albumId = `mem_ev_${completionKey}`;
    if (!nextAlbum.some((m) => m.id === albumId)) {
      nextAlbum.push({
        id: albumId,
        title: event.title,
        day: life.day,
        season: life.season,
        venueNodeId: event.venueNodeId ?? state.currentNodeId,
        entityIds: event.entityId ? [event.entityId] : [],
        summary: choice.outcomeText,
        kind: event.kind,
      });
    }
  }

  let next: GameStateSnapshot = {
    ...state,
    currencies: { ...state.currencies, gold },
    entities: nextEntities,
    dialogueFlags: nextFlags,
    lifeSim: {
      ...life,
      mood,
      energy,
      condition: computeCondition(mood, energy, life.lateNightFatigue),
      completedEventIds,
      eventChoiceHistory,
      activeEventId: life.activeEventId === event.id ? null : life.activeEventId,
      lastEncounterDay: event.kind === 'encounter' ? life.day : life.lastEncounterDay,
      memoryAlbum: nextAlbum,
      keepsakes: nextKeepsakes,
      earnedTitles: nextTitles,
      activeTitle: nextActiveTitle,
    },
  };
  next = markStamp(next, 'visit_errand');

  return {
    ok: true,
    state: next,
    message: `${event.title}: ${choice.outcomeText}`,
    pills,
  };
}
