import { getSceneProfile } from '../data/sceneProfiles';
import { GameStateSnapshot, WorldPack } from '../types/game';
import {
  DateVibe,
  MinigameId,
  SceneProfileId,
  ScenePulseState,
  ScheduledDateEntry,
  TimeSlot,
} from '../types/lifeSim';
import { Ruleset } from '../types/ruleset';
import { advanceLifeSlot, computeCondition, TIME_SLOTS } from './lifeClock';
import { validateAdultAge } from './lifeProfile';
import {
  applyBondDelta,
  createInitialRelationship,
  getTierLabel,
  scoreGift,
} from './relationships';
import { applySceneBeat, clampBar, createScenePulseState, deriveScenePhase, scoreSceneVibe } from './scenePulse';

export const DATE_VIBE_REWARDS: Record<DateVibe, { bond: number; mood: number; label: string }> = {
  awkward: { bond: 10, mood: 4, label: 'Awkward' },
  nice: { bond: 40, mood: 12, label: 'Nice' },
  great: { bond: 65, mood: 20, label: 'Great' },
  unforgettable: { bond: 90, mood: 28, label: 'Unforgettable' },
};

export const STOOD_UP_BOND_PENALTY = -35;

export function evaluateDateConflicts(
  state: Pick<GameStateSnapshot, 'lifeSim'>,
  day: number,
  slot: TimeSlot,
  excludingDateId?: string,
): ScheduledDateEntry[] {
  const entries = state.lifeSim?.scheduledDates ?? [];
  return entries.filter(
    (d) =>
      d.status === 'scheduled' &&
      d.day === day &&
      d.slot === slot &&
      (!excludingDateId || d.id !== excludingDateId),
  );
}

export function scheduleDate(
  state: GameStateSnapshot,
  input: {
    entityId: string;
    venueNodeId: string;
    day: number;
    slot: TimeSlot;
    kind: 'hangout' | 'date';
  },
): { ok: boolean; state: GameStateSnapshot; entry?: ScheduledDateEntry; conflicts: ScheduledDateEntry[]; message: string } {
  const life = state.lifeSim;
  if (!life) return { ok: false, state, conflicts: [], message: 'No Slice of Life state.' };
  const npc = state.entities[input.entityId];
  if (!npc || npc.isPlayer || npc.relationship?.archived) {
    return { ok: false, state, conflicts: [], message: 'Resident not found.' };
  }
  if (!validateAdultAge(npc.lifeProfile?.age).ok) {
    return { ok: false, state, conflicts: [], message: 'Character must be an adult aged 18+.' };
  }
  if (input.day < life.day || (input.day === life.day && TIME_SLOTS.indexOf(input.slot) < TIME_SLOTS.indexOf(life.slot))) {
    return { ok: false, state, conflicts: [], message: 'Cannot schedule plans in the past.' };
  }
  const existingSameNpc = (life.scheduledDates ?? []).some(
    (d) =>
      d.status === 'scheduled' &&
      d.entityId === input.entityId &&
      d.day === input.day &&
      d.slot === input.slot,
  );
  if (existingSameNpc) {
    return { ok: false, state, conflicts: [], message: `${npc.name} is already scheduled in that slot.` };
  }
  if (npc.relationship?.status === 'tense') {
    return { ok: false, state, conflicts: [], message: `${npc.name} is tense right now — apologize first before booking plans.` };
  }
  if (input.kind === 'date' && (npc.relationship?.tier ?? 0) < 1) {
    return { ok: false, state, conflicts: [], message: `Reach Bond Tier 1 with ${npc.name} to invite them on a date (try a casual Hangout first).` };
  }

  const conflicts = evaluateDateConflicts(state, input.day, input.slot);
  const id = `date_${input.entityId}_${input.day}_${input.slot}_${state.nextIdCounter}`;
  const entry: ScheduledDateEntry = {
    id,
    entityId: input.entityId,
    venueNodeId: input.venueNodeId,
    day: input.day,
    slot: input.slot,
    kind: input.kind,
    status: 'scheduled',
    source: 'manual',
  };
  const conflictNames = conflicts
    .map((c) => state.entities[c.entityId]?.name.split(' ')[0] ?? c.entityId)
    .join(', ');
  const msg = conflicts.length > 0
    ? `Booked ${input.kind} with ${npc.name} (Day ${input.day} ${input.slot}) — Calendar conflict with ${conflictNames}! Reschedule or invite both.`
    : `Scheduled ${input.kind} with ${npc.name} for Day ${input.day} (${input.slot}).`;

  return {
    ok: true,
    state: {
      ...state,
      nextIdCounter: state.nextIdCounter + 1,
      lifeSim: {
        ...life,
        scheduledDates: [...(life.scheduledDates ?? []), entry],
      },
    },
    entry,
    conflicts,
    message: msg,
  };
}

export function cancelScheduledDate(
  state: GameStateSnapshot,
  dateId: string,
): { ok: boolean; state: GameStateSnapshot; message: string } {
  const life = state.lifeSim;
  if (!life) return { ok: false, state, message: 'No Slice of Life state.' };
  const target = (life.scheduledDates ?? []).find((d) => d.id === dateId && d.status === 'scheduled');
  if (!target) return { ok: false, state, message: 'Scheduled date not found.' };
  const npcName = state.entities[target.entityId]?.name ?? target.entityId;
  return {
    ok: true,
    state: {
      ...state,
      lifeSim: {
        ...life,
        scheduledDates: (life.scheduledDates ?? []).map((d) =>
          d.id === dateId ? { ...d, status: 'cancelled' as const } : d,
        ),
      },
    },
    message: `Cancelled plan with ${npcName} ahead of time (zero penalty).`,
  };
}

export function startDateSession(
  state: GameStateSnapshot,
  entityIds: string[],
  venueNodeId: string,
  profileId: SceneProfileId = 'date',
): { ok: boolean; state: GameStateSnapshot; message: string } {
  const life = state.lifeSim;
  if (!life) return { ok: false, state, message: 'No Slice of Life state.' };
  if (profileId === 'explicit') {
    return {
      ok: false,
      state,
      message: 'Explicit sex scenes must start through createActiveExplicitScene / SOL_BEGIN_EXPLICIT_SCENE.',
    };
  }
  const player = state.partyIds.map((id) => state.entities[id]).find((e) => e?.isPlayer);
  const playerAgeVal = player?.lifeProfile?.age ?? player?.age;
  if (!player || !validateAdultAge(playerAgeVal).ok) {
    return { ok: false, state, message: 'Protagonist must be an adult aged 18 or older.' };
  }
  const validIds = Array.from(new Set(entityIds)).filter((id) => {
    const ent = state.entities[id];
    const ageVal = ent?.lifeProfile?.age ?? ent?.age;
    return Boolean(ent && !ent.isPlayer && !ent.relationship?.archived && validateAdultAge(ageVal).ok);
  });
  if (validIds.length === 0) {
    return { ok: false, state, message: 'Select at least one adult resident (18+) to spend time with.' };
  }
  const pulse = createScenePulseState(profileId, validIds, venueNodeId, life.energy);
  const names = validIds.map((id) => state.entities[id].name.split(' ')[0]).join(' & ');
  return {
    ok: true,
    state: {
      ...state,
      currentNodeId: venueNodeId,
      lifeSim: {
        ...life,
        activeDate: pulse,
        showScenePulse: life.showScenePulse !== false,
      },
    },
    message: `Started ${getSceneProfile(profileId).title} with ${names}.`,
  };
}

export function applyDateSceneBeat(
  state: GameStateSnapshot,
  input: { actionId?: string; freeformText?: string },
): { ok: boolean; state: GameStateSnapshot; pulse?: ScenePulseState; message: string } {
  const life = state.lifeSim;
  if (!life || !life.activeDate) return { ok: false, state, message: 'No active date scene.' };
  const profile = getSceneProfile(life.activeDate.profileId);
  const res = applySceneBeat(life.activeDate, profile, input);
  return {
    ok: true,
    state: {
      ...state,
      lifeSim: {
        ...life,
        activeDate: res.pulse,
      },
    },
    pulse: res.pulse,
    message: res.summary,
  };
}

export function applyMinigameBonusToDate(
  state: GameStateSnapshot,
  game: MinigameId,
  score: number,
): { state: GameStateSnapshot; revealedTag?: string; message: string } {
  const life = state.lifeSim;
  if (!life) return { state, message: 'No Slice of Life state.' };
  const clampedScore = Math.max(0, Math.min(100, Math.round(score)));
  const active = life.activeDate;
  const nextEntities = { ...state.entities };
  let revealedTag: string | undefined;

  // Conversation Deck reveals ≥1 undiscovered preference tag on strong score (>= 70)
  if (game === 'conversation_deck' && clampedScore >= 70 && active?.entityIds.length) {
    const npcId = active.entityIds[0];
    const npc = nextEntities[npcId];
    const prof = npc?.lifeProfile;
    const rel = npc?.relationship;
    if (npc && prof && rel) {
      const candidates: Array<{ tag: string; reaction: 'loved' | 'liked' | 'disliked' | 'hated' }> = [
        ...(prof.lovedTags ?? []).map((tag) => ({ tag, reaction: 'loved' as const })),
        ...(prof.likedTags ?? []).map((tag) => ({ tag, reaction: 'liked' as const })),
        ...(prof.dislikedTags ?? []).map((tag) => ({ tag, reaction: 'disliked' as const })),
        ...(prof.hatedTags ?? []).map((tag) => ({ tag, reaction: 'hated' as const })),
      ];
      const matrix = { ...(rel.discoveredMatrix ?? {}) };
      const undiscovered = candidates.find((c) => !(c.tag.toLowerCase() in matrix));
      if (undiscovered) {
        revealedTag = undiscovered.tag;
        matrix[undiscovered.tag.toLowerCase()] = undiscovered.reaction;
        nextEntities[npcId] = {
          ...npc,
          relationship: {
            ...rel,
            discoveredTags: Array.from(new Set([...(rel.discoveredTags ?? []), undiscovered.tag.toLowerCase()])),
            discoveredMatrix: matrix,
          },
        };
      }
    }
  }

  let nextActive = active;
  if (active) {
    const progressBoost = Math.round(clampedScore * 0.3);
    const comfortBoost = Math.round(clampedScore * 0.25);
    const intensityBoost = Math.round(clampedScore * 0.15);
    const nextProgress = clampBar(active.progress + progressBoost);
    nextActive = {
      ...active,
      progress: nextProgress,
      comfort: clampBar(active.comfort + comfortBoost),
      intensity: clampBar(active.intensity + (active.profileId === 'repair' ? -intensityBoost : intensityBoost)),
      phase: deriveScenePhase(nextProgress, active.completed),
      minigameResult: { game, score: clampedScore, revealedTag },
    };
  }

  const label =
    game === 'order_builder'
      ? 'Order Builder'
      : game === 'shelf_match'
        ? 'Shelf Match'
        : game === 'rhythm_ring'
          ? 'Rhythm Ring Tap'
          : 'Conversation Deck';
  const revealText = revealedTag ? ` Learned preference: #${revealedTag}!` : '';
  return {
    state: {
      ...state,
      entities: nextEntities,
      lifeSim: {
        ...life,
        activeDate: nextActive,
      },
    },
    revealedTag,
    message: `${label} scored ${clampedScore}/100.${revealText}`,
  };
}

export function checkOutfitMatchBonus(
  state: GameStateSnapshot,
  npcId: string,
): number {
  const player = state.partyIds.map((id) => state.entities[id]).find((e) => e?.isPlayer);
  const npc = state.entities[npcId];
  const style = player?.lifeProfile?.outfitStyle?.toLowerCase();
  if (!style || !npc?.lifeProfile) return 0;
  const loves = (npc.lifeProfile.lovedTags ?? []).map((t) => t.toLowerCase());
  const likes = (npc.lifeProfile.likedTags ?? []).map((t) => t.toLowerCase());
  const tier = npc.relationship?.tier ?? 0;
  if (loves.includes(style) || likes.includes(style)) {
    return tier >= 4 ? 15 : 8;
  }
  return 0;
}

export interface FinishDateResult {
  ok: boolean;
  state: GameStateSnapshot;
  vibe: DateVibe;
  bondDeltaByEntity: Record<string, number>;
  slept: boolean;
  message: string;
  pills: string[];
}

export function finishDateSession(
  state: GameStateSnapshot,
  ruleset: Ruleset,
  pack: WorldPack,
): FinishDateResult {
  const life = state.lifeSim;
  if (!life || !life.activeDate) {
    return { ok: false, state, vibe: 'nice', bondDeltaByEntity: {}, slept: false, message: 'No active date scene.', pills: [] };
  }
  const pulse = life.activeDate;
  const vibe = pulse.outcome ?? scoreSceneVibe(pulse);
  const reward = DATE_VIBE_REWARDS[vibe];
  const nextEntities = { ...state.entities };
  const bondDeltaByEntity: Record<string, number> = {};
  const nextAnniversaries = [...(life.anniversaryLogs ?? [])];
  const nextAlbum = [...(life.memoryAlbum ?? [])];
  const summaryNames: string[] = [];

  for (const id of pulse.entityIds) {
    const ent = nextEntities[id];
    if (!ent || ent.isPlayer) continue;
    const rel = ent.relationship ?? createInitialRelationship({ met: true });
    const outfitBonus = checkOutfitMatchBonus(state, id);
    const totalRawBond = reward.bond + outfitBonus;

    // Increment hangoutsCompleted FIRST so crossing into Tier 3 unlocks cleanly!
    const repaired = rel.status === 'tense' && pulse.profileId === 'repair' && vibe !== 'awkward';
    const restoredStatus =
      rel.previousRomanticStatus ??
      (rel.tier >= 3 ? 'close_friend' : rel.tier === 2 ? 'friend' : 'acquaintance');
    const baseRel = {
      ...rel,
      met: true,
      status: rel.status === 'unmet' ? 'acquaintance' : repaired ? restoredStatus : rel.status,
      previousRomanticStatus: repaired ? undefined : rel.previousRomanticStatus,
      tensionReason: repaired ? undefined : rel.tensionReason,
      hangoutsCompleted: rel.hangoutsCompleted + 1,
      lastMetDay: life.day,
    };
    const bondRes = applyBondDelta(baseRel, totalRawBond, {
      pace: life.config.bondPace,
      currentDay: life.day,
      source: 'hangout',
    });
    bondDeltaByEntity[id] = bondRes.appliedDelta;

    const milestones = [...(bondRes.relationship.milestones ?? [])];
    const isRomantic = bondRes.relationship.status === 'dating' || bondRes.relationship.status === 'partner' || bondRes.relationship.status === 'qpp';
    const hasAnniversary = nextAnniversaries.some((a) => a.entityId === id);
    if (isRomantic && !hasAnniversary) {
      const label = `First ${bondRes.relationship.status === 'qpp' ? 'QPP' : 'date'} anniversary`;
      nextAnniversaries.push({ entityId: id, day: life.day, label });
      milestones.push({ id: `ms_${id}_anniv_${life.day}`, tier: bondRes.relationship.tier, day: life.day, label });
      nextAlbum.push({
        id: `mem_anniv_${id}_${life.day}`,
        title: `${ent.name.split(' ')[0]} · ${label}`,
        day: life.day,
        season: life.season,
        venueNodeId: pulse.venueNodeId,
        entityIds: [...pulse.entityIds],
        summary: `A memorable ${reward.label.toLowerCase()} outing together.`,
        kind: 'anniversary',
      });
    } else if (vibe === 'unforgettable') {
      milestones.push({ id: `ms_${id}_date_${life.day}_${milestones.length}`, tier: bondRes.relationship.tier, day: life.day, label: `Unforgettable date at ${state.currentNodeId}` });
      nextAlbum.push({
        id: `mem_date_${id}_${life.day}_${nextAlbum.length}`,
        title: `Unforgettable outing with ${ent.name.split(' ')[0]}`,
        day: life.day,
        season: life.season,
        venueNodeId: pulse.venueNodeId,
        entityIds: [...pulse.entityIds],
        summary: pulse.summary ?? `${reward.label} time together.`,
        kind: 'date',
      });
    }

    nextEntities[id] = {
      ...ent,
      relationship: { ...bondRes.relationship, milestones },
    };
    summaryNames.push(`${ent.name.split(' ')[0]} (+${bondRes.appliedDelta} Bond${outfitBonus > 0 ? ', Outfit!' : ''})`);
  }

  // Mark matching scheduled date completed
  const nextScheduled = (life.scheduledDates ?? []).map((d) =>
    d.status === 'scheduled' &&
    d.day === life.day &&
    pulse.entityIds.includes(d.entityId) &&
    d.slot === life.slot
      ? { ...d, status: 'completed' as const }
      : d,
  );

  const energyDelta = Math.min(0, Math.max(-25, pulse.energy - life.energy));
  const pre: GameStateSnapshot = {
    ...state,
    entities: nextEntities,
    lifeSim: {
      ...life,
      activeDate: null,
      scheduledDates: nextScheduled,
      anniversaryLogs: nextAnniversaries,
      memoryAlbum: nextAlbum,
    },
  };

  const slotRes = advanceLifeSlot(pre, ruleset, pack, {
    strenuous: false,
    energyDelta,
    moodDelta: reward.mood,
    reason: `${reward.label} outing with ${pulse.entityIds.map((i) => nextEntities[i]?.name.split(' ')[0] ?? i).join(' & ')}.`,
  });

  // Also ensure mood/energy condition reflects updated state
  const finalLife = slotRes.state.lifeSim!;
  const updatedState: GameStateSnapshot = {
    ...slotRes.state,
    lifeSim: {
      ...finalLife,
      condition: computeCondition(finalLife.mood, finalLife.energy, finalLife.lateNightFatigue),
    },
  };

  return {
    ok: true,
    state: updatedState,
    vibe,
    bondDeltaByEntity,
    slept: slotRes.slept,
    message: `${reward.label} ${getSceneProfile(pulse.profileId).title}! ${summaryNames.join(', ')} · +${reward.mood} Mood.`,
    pills: [
      `${reward.label}!`,
      `+${reward.mood} Mood`,
      ...Object.values(bondDeltaByEntity).slice(0, 1).map((d) => `+${d} Bond`),
      ...slotRes.pills,
    ],
  };
}

/**
 * Checks if any scheduled date/hangout window has passed without being attended.
 * Standing someone up applies -35 Bond + Tension + memory note.
 */
export function checkMissedScheduledDates(
  state: GameStateSnapshot,
  newDay: number,
  newSlot: TimeSlot,
): { state: GameStateSnapshot; missedMessages: string[] } {
  const life = state.lifeSim;
  if (!life || !life.scheduledDates?.length) return { state, missedMessages: [] };

  const newSlotIdx = TIME_SLOTS.indexOf(newSlot);
  const nextEntities = { ...state.entities };
  let nextCounter = state.nextIdCounter;
  const missedMessages: string[] = [];

  const nextScheduled = life.scheduledDates.map((d) => {
    if (d.status !== 'scheduled') return d;
    const dSlotIdx = TIME_SLOTS.indexOf(d.slot);
    const isPast = d.day < newDay || (d.day === newDay && dSlotIdx < newSlotIdx);
    if (!isPast) return d;

    const npc = nextEntities[d.entityId];
    if (npc && !npc.isPlayer) {
      const rel = npc.relationship ?? createInitialRelationship({ met: true });
      const bRes = applyBondDelta(rel, STOOD_UP_BOND_PENALTY, {
        pace: life.config.bondPace,
        currentDay: newDay,
        source: 'hangout',
        alreadyScaled: true,
      });
      const reason = `Stood up for scheduled ${d.kind} on Day ${d.day} (${d.slot}).`;
      const mem = {
        id: `mem_${nextCounter++}`,
        nodeId: d.venueNodeId,
        text: `Felt hurt after being stood up for a ${d.kind} on Day ${d.day}.`,
        day: newDay,
      };
      const savedRomantic =
        rel.status === 'dating' || rel.status === 'partner' || rel.status === 'qpp'
          ? rel.status
          : rel.previousRomanticStatus;
      nextEntities[d.entityId] = {
        ...npc,
        memoryNotes: [...(npc.memoryNotes ?? []), mem].slice(-12),
        relationship: {
          ...bRes.relationship,
          status: 'tense',
          previousRomanticStatus: savedRomantic,
          tensionReason: reason,
          milestones: [
            ...(bRes.relationship.milestones ?? []),
            { id: `ms_${npc.id}_missed_${d.day}_${d.slot}`, tier: bRes.relationship.tier, day: newDay, label: reason },
          ],
        },
      };
      missedMessages.push(
        `Missed ${d.kind} with ${npc.name} (Day ${d.day} ${d.slot}): ${STOOD_UP_BOND_PENALTY} Bond · Tension (${getTierLabel(bRes.relationship.tier, 'tense')}).`,
      );
    }
    return { ...d, status: 'missed' as const };
  });

  if (missedMessages.length === 0) return { state, missedMessages };
  return {
    state: {
      ...state,
      entities: nextEntities,
      nextIdCounter: nextCounter,
      lifeSim: {
        ...life,
        scheduledDates: nextScheduled,
      },
    },
    missedMessages,
  };
}

/** Helper used by Conversation Deck / Gift hints to score a topic tag against an NPC. */
export function scoreTopicTagForNpc(
  tag: string,
  state: GameStateSnapshot,
  npcId: string,
): 'loved' | 'liked' | 'neutral' | 'disliked' | 'hated' {
  const npc = state.entities[npcId];
  if (!npc) return 'neutral';
  return scoreGift(
    {
      id: `topic_${tag}`,
      name: tag,
      type: 'material',
      rarity: 'common',
      description: '',
      stackable: true,
      maxStack: 1,
      baseValue: 0,
      lifeTags: [tag],
    },
    npc,
  ).reaction;
}
