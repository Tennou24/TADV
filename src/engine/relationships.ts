import { Entity, GameStateSnapshot, ItemDef } from '../types/game';
import {
  BondPace,
  GiftReaction,
  LifeSimConfig,
  LifeSimState,
  RelationshipState,
  RelationshipStatus,
} from '../types/lifeSim';
import { checkPairingCompatibility, evaluateMonogamyStatus } from './lifeProfile';

export const BOND_THRESHOLDS = [0, 100, 250, 450, 700, 950] as const;
export const MAX_BOND = 1000;
export const MAX_DAILY_RP_BOND = 8;

export const BOND_PACE_MULTIPLIERS: Record<BondPace, number> = {
  story: 1.5,
  balanced: 1.0,
  slow_burn: 0.6,
};

export const GIFT_BASE_DELTAS: Record<GiftReaction, number> = {
  loved: 80,
  liked: 45,
  neutral: 20,
  disliked: -20,
  hated: -40,
};

export const TIER_PERKS: Record<0 | 1 | 2 | 3 | 4 | 5, string> = {
  0: 'Free RP, 1 gift/day, daily Advise, basic schedule once met.',
  1: 'Live location & first gift hint unlocked (Phone pings in Stage 3).',
  2: '✨ Synergy bonus active (+35% XP / Bond on shared activities) & Heart Event #1.',
  3: 'Relationship Gate unlocked (Confess / Ask for QPP / Stay Friends).',
  4: 'Late-night hangouts, boosted outfit bonus & nickname unlocked.',
  5: 'Finale keepsake, profile title & max Synergy perk.',
};

export function createInitialRelationship(options: { met?: boolean } = {}): RelationshipState {
  const met = Boolean(options.met);
  return {
    bond: 0,
    tier: 0,
    ready: false,
    status: met ? 'acquaintance' : 'unmet',
    met,
    hangoutsCompleted: 0,
    dailyBondGain: 0,
    dailyGiftGiven: false,
    dailyAdviseDone: false,
    discoveredTags: [],
    discoveredMatrix: {},
    milestones: [],
    adviseSeenIds: [],
  };
}

export function getTierLabel(tier: number, status?: RelationshipStatus): string {
  if (status === 'tense') return 'Tense';
  if (status === 'partner') return 'Partner';
  if (status === 'dating') return 'Dating';
  if (status === 'qpp') return 'QPP';
  if (status === 'platonic' && tier >= 3) {
    return tier === 5 ? 'Anchor' : 'Close Friend';
  }
  switch (tier) {
    case 0:
      return 'Stranger';
    case 1:
      return 'Acquaintance';
    case 2:
      return 'Friend';
    case 3:
      return 'Close Friend';
    case 4:
      return 'Trusted';
    case 5:
      return 'Soulbound';
    default:
      return 'Stranger';
  }
}

export function getNextThreshold(tier: number): number | null {
  if (tier >= 5) return null;
  return BOND_THRESHOLDS[(tier + 1) as 1 | 2 | 3 | 4 | 5];
}

export function scaleBondDelta(rawDelta: number, pace: BondPace): number {
  if (rawDelta <= 0) return Math.round(rawDelta);
  return Math.round(rawDelta * BOND_PACE_MULTIPLIERS[pace]);
}

export function isNpcBirthday(entity: Entity, lifeSim: Pick<LifeSimState, 'season' | 'dayOfSeason'>): boolean {
  const b = entity.lifeProfile?.birthday;
  return Boolean(b && b.season === lifeSim.season && b.day === lifeSim.dayOfSeason);
}

export function getSameGiftMultiplier(
  rel: RelationshipState,
  itemId: string,
  currentDay: number,
): { multiplier: 1 | 0.5 | 0.25; nextStreak: number } {
  const withinFatigueWindow =
    rel.lastGiftItemId === itemId &&
    rel.lastGiftDay !== undefined &&
    currentDay - rel.lastGiftDay <= 2;

  if (!withinFatigueWindow) {
    return { multiplier: 1, nextStreak: 1 };
  }
  const nextStreak = (rel.sameGiftStreak ?? 1) + 1;
  if (nextStreak === 2) return { multiplier: 0.5, nextStreak };
  return { multiplier: 0.25, nextStreak };
}

export function scoreGift(
  item: ItemDef,
  entity: Entity,
): { reaction: GiftReaction; matchedTag?: string } {
  const tags = (item.lifeTags ?? []).map((t) => t.toLowerCase());
  const profile = entity.lifeProfile;
  if (!profile || tags.length === 0) {
    return { reaction: 'neutral' };
  }
  const findMatch = (list?: string[]) => {
    if (!list?.length) return undefined;
    const norm = new Set(list.map((t) => t.toLowerCase()));
    return tags.find((t) => norm.has(t));
  };

  const hated = findMatch(profile.hatedTags);
  if (hated) return { reaction: 'hated', matchedTag: hated };
  const loved = findMatch(profile.lovedTags);
  if (loved) return { reaction: 'loved', matchedTag: loved };
  const disliked = findMatch(profile.dislikedTags);
  if (disliked) return { reaction: 'disliked', matchedTag: disliked };
  const liked = findMatch(profile.likedTags);
  if (liked) return { reaction: 'liked', matchedTag: liked };
  return { reaction: 'neutral' };
}

export interface BondDeltaOutcome {
  relationship: RelationshipState;
  appliedDelta: number;
  blockedReason?: 'daily_rp_cap' | 'needs_hangout' | 'daily_tier_limit';
}

export function applyBondDelta(
  current: RelationshipState,
  rawDelta: number,
  options: {
    pace: BondPace;
    currentDay: number;
    source?: 'rp' | 'gift' | 'advise' | 'apologize' | 'hangout' | 'milestone';
    alreadyScaled?: boolean;
  },
): BondDeltaOutcome {
  let delta = options.alreadyScaled ? Math.round(rawDelta) : scaleBondDelta(rawDelta, options.pace);
  let blockedReason: BondDeltaOutcome['blockedReason'];

  if (options.source === 'rp' && delta > 0) {
    const clampedOp = Math.min(3, delta);
    const remaining = Math.max(0, MAX_DAILY_RP_BOND - current.dailyBondGain);
    if (remaining <= 0) {
      delta = 0;
      blockedReason = 'daily_rp_cap';
    } else {
      delta = Math.min(clampedOp, remaining);
    }
  } else if (options.source === 'rp' && delta < 0) {
    delta = Math.max(-5, delta);
  }

  let nextBond = Math.max(0, Math.min(MAX_BOND, current.bond + delta));
  let nextReady = current.ready;

  const nextThreshold = getNextThreshold(current.tier);
  if (nextThreshold !== null && nextBond >= nextThreshold) {
    const nextTier = (current.tier + 1) as 1 | 2 | 3 | 4 | 5;
    if (nextTier === 3 && current.hangoutsCompleted < 1) {
      nextBond = nextThreshold - 1;
      nextReady = false;
      blockedReason = 'needs_hangout';
    } else if (current.lastTierUpDay === options.currentDay) {
      nextBond = nextThreshold - 1;
      nextReady = false;
      blockedReason = 'daily_tier_limit';
    } else {
      nextReady = true;
      // Bank overflow cleanly up to the threshold AFTER the next one minus 1 (never skips two tiers).
      const bankCap =
        nextTier < 5 ? BOND_THRESHOLDS[(nextTier + 1) as 2 | 3 | 4 | 5] - 1 : MAX_BOND;
      nextBond = Math.min(nextBond, bankCap);
    }
  } else {
    nextReady = false;
  }

  const nextDailyGain =
    options.source === 'rp' && delta > 0 ? current.dailyBondGain + delta : current.dailyBondGain;

  return {
    relationship: {
      ...current,
      bond: nextBond,
      ready: nextReady,
      dailyBondGain: nextDailyGain,
    },
    appliedDelta: nextBond - current.bond,
    blockedReason,
  };
}

export function advanceReadyTier(
  entity: Entity,
  currentDay: number,
): { ok: true; entity: Entity; message: string } | { ok: false; message: string } {
  const rel = entity.relationship ?? createInitialRelationship({ met: true });
  if (!rel.ready) {
    return { ok: false, message: `${entity.name} is not ready for a tier-up yet.` };
  }
  if (rel.tier >= 5) {
    return { ok: false, message: `${entity.name} is already at max Bond Tier 5.` };
  }
  const requiredThreshold = getNextThreshold(rel.tier);
  if (requiredThreshold !== null && rel.bond < requiredThreshold) {
    return { ok: false, message: `${entity.name} needs ${requiredThreshold} Bond before reaching Tier ${rel.tier + 1}.` };
  }
  const nextTier = (rel.tier + 1) as 1 | 2 | 3 | 4 | 5;
  if (rel.lastTierUpDay === currentDay) {
    return { ok: false, message: `${entity.name} already reached a new Bond tier today.` };
  }
  if (nextTier === 3 && rel.hangoutsCompleted < 1) {
    return {
      ok: false,
      message: `Complete at least 1 hangout or date with ${entity.name} before reaching Tier 3.`,
    };
  }

  const keepStatus =
    rel.status === 'dating' ||
    rel.status === 'qpp' ||
    rel.status === 'platonic' ||
    rel.status === 'partner' ||
    rel.status === 'tense';

  const nextStatus: RelationshipStatus = keepStatus
    ? nextTier === 5 && rel.status === 'dating'
      ? 'partner'
      : rel.status
    : nextTier === 1
      ? 'acquaintance'
      : nextTier === 2
        ? 'friend'
        : 'close_friend';

  const label = getTierLabel(nextTier, nextStatus);
  const milestone = {
    id: `ms_${entity.id}_t${nextTier}`,
    tier: nextTier,
    day: currentDay,
    label: `Reached Tier ${nextTier} (${label})`,
  };

  // Re-evaluate if banked overflow qualifies for another day's milestone — never auto-skips same day!
  const nextRel: RelationshipState = {
    ...rel,
    met: true,
    tier: nextTier,
    ready: false,
    status: nextStatus,
    lastTierUpDay: currentDay,
    milestones: [...(rel.milestones ?? []), milestone],
  };

  return {
    ok: true,
    entity: { ...entity, relationship: nextRel },
    message: `${entity.name} reached Bond Tier ${nextTier} — ${label}!`,
  };
}

export function giveGiftToNpc(
  entity: Entity,
  item: ItemDef,
  lifeSim: LifeSimState,
): { ok: true; entity: Entity; reaction: GiftReaction; delta: number; birthdayBonus: boolean; fatigueMult: number; message: string } | { ok: false; message: string } {
  const rel = entity.relationship ?? createInitialRelationship({ met: true });
  if (rel.dailyGiftGiven) {
    return { ok: false, message: `You already gave ${entity.name} a gift today.` };
  }
  const { reaction, matchedTag } = scoreGift(item, entity);
  const baseDelta = GIFT_BASE_DELTAS[reaction];
  const birthdayBonus = isNpcBirthday(entity, lifeSim);
  const { multiplier: fatigueMult, nextStreak } = getSameGiftMultiplier(rel, item.id, lifeSim.day);

  const scaledByPace = scaleBondDelta(baseDelta, lifeSim.config.bondPace);
  const afterBirthday = birthdayBonus && scaledByPace > 0 ? scaledByPace * 3 : scaledByPace;
  const finalDelta = Math.round(afterBirthday * fatigueMult);

  const metRel: RelationshipState = {
    ...rel,
    met: true,
    status: rel.status === 'unmet' ? 'acquaintance' : rel.status,
    lastMetDay: lifeSim.day,
  };

  const outcome = applyBondDelta(metRel, finalDelta, {
    pace: lifeSim.config.bondPace,
    currentDay: lifeSim.day,
    source: 'gift',
    alreadyScaled: true,
  });

  const discoveredTags = new Set(rel.discoveredTags ?? []);
  const discoveredMatrix = { ...(rel.discoveredMatrix ?? {}) };
  if (matchedTag && reaction !== 'neutral') {
    discoveredTags.add(matchedTag);
    discoveredMatrix[matchedTag] = reaction;
  }

  const nextRel: RelationshipState = {
    ...outcome.relationship,
    dailyGiftGiven: true,
    lastGiftItemId: item.id,
    lastGiftDay: lifeSim.day,
    sameGiftStreak: nextStreak,
    discoveredTags: Array.from(discoveredTags),
    discoveredMatrix,
  };

  const reactLabel = reaction.charAt(0).toUpperCase() + reaction.slice(1);
  const notes: string[] = [];
  if (birthdayBonus && scaledByPace > 0) notes.push('Birthday ×3');
  if (fatigueMult < 1) notes.push(`Repeat ${Math.round(fatigueMult * 100)}%`);
  if (outcome.blockedReason === 'needs_hangout') notes.push('Needs 1 hangout for Tier 3');
  if (outcome.blockedReason === 'daily_tier_limit') notes.push('1 tier-up/day cap');
  if (nextRel.ready && !rel.ready) notes.push('READY!');

  const deltaText = outcome.appliedDelta >= 0 ? `+${outcome.appliedDelta}` : `${outcome.appliedDelta}`;
  return {
    ok: true,
    entity: { ...entity, relationship: nextRel },
    reaction,
    delta: outcome.appliedDelta,
    birthdayBonus: birthdayBonus && scaledByPace > 0,
    fatigueMult,
    message: `Gave ${item.name} to ${entity.name}: ${reactLabel} (${deltaText} Bond${notes.length ? ` · ${notes.join(', ')}` : ''}).`,
  };
}

export function getExistingRomanticPartnerIds(entities: Record<string, Entity>): string[] {
  return Object.values(entities)
    .filter((e) => {
      if (e.isPlayer) return false;
      const st = e.relationship?.status;
      const prev = e.relationship?.previousRomanticStatus;
      return (
        st === 'dating' ||
        st === 'partner' ||
        (st === 'tense' && (prev === 'dating' || prev === 'partner'))
      );
    })
    .map((e) => e.id);
}

export function attemptConfess(
  player: Entity,
  npc: Entity,
  allEntities: Record<string, Entity>,
  config: Pick<LifeSimConfig, 'pairingMode' | 'relationshipModel'>,
  currentDay: number,
):
  | { ok: true; outcome: 'accepted' | 'tension_conflict'; entity: Entity; message: string }
  | { ok: false; message: string } {
  const rel = npc.relationship;
  if (!rel || !rel.met || rel.tier < 3) {
    return { ok: false, message: `Reach Bond Tier 3 with ${npc.name} before confessing.` };
  }
  if (rel.status === 'tense') {
    return { ok: false, message: `${npc.name} is tense right now. Apologize / talk it out first.` };
  }
  if (rel.status === 'dating' || rel.status === 'partner') {
    return { ok: false, message: `You’re already dating ${npc.name}.` };
  }
  if (rel.status === 'qpp') {
    return { ok: false, message: `${npc.name} is already your QPP.` };
  }
  if (!player.lifeProfile || !npc.lifeProfile) {
    return { ok: false, message: 'Character profiles are missing.' };
  }
  const compat = checkPairingCompatibility(player.lifeProfile, npc.lifeProfile, config);
  if (!compat.romanticAllowed) {
    return {
      ok: false,
      message:
        compat.reason === 'platonic_only_world'
          ? 'This world is set to Platonic Only — try Ask for QPP or Stay Friends.'
          : `${npc.name} isn’t open to a romantic pairing here (${compat.reason.replace(/_/g, ' ')}).`,
    };
  }

  const existingPartners = getExistingRomanticPartnerIds(allEntities);
  const mono = evaluateMonogamyStatus(existingPartners, npc.id, config.relationshipModel);
  if (!mono.clear) {
    const otherNames = mono.conflictPartnerIds.map((id) => allEntities[id]?.name ?? id).join(', ');
    const tenseRel: RelationshipState = {
      ...rel,
      status: 'tense',
      tensionReason: `Monogamous conflict — already dating ${otherNames}.`,
      milestones: [
        ...(rel.milestones ?? []),
        { id: `ms_${npc.id}_tense_${currentDay}`, tier: rel.tier, day: currentDay, label: `Tension: already dating ${otherNames}` },
      ],
    };
    return {
      ok: true,
      outcome: 'tension_conflict',
      entity: { ...npc, relationship: tenseRel },
      message: `${npc.name} pulls back — you’re already dating ${otherNames} in Monogamous mode. (${npc.name} is now Tense.)`,
    };
  }

  const nextStatus: RelationshipStatus = rel.tier >= 5 ? 'partner' : 'dating';
  const nextRel: RelationshipState = {
    ...rel,
    status: nextStatus,
    tensionReason: undefined,
    milestones: [
      ...(rel.milestones ?? []),
      { id: `ms_${npc.id}_confess_${currentDay}`, tier: rel.tier, day: currentDay, label: `Started ${nextStatus === 'partner' ? 'partnership' : 'dating'}` },
    ],
  };
  return {
    ok: true,
    outcome: 'accepted',
    entity: { ...npc, relationship: nextRel },
    message: `${npc.name} smiled and said yes! Status is now ${getTierLabel(rel.tier, nextStatus)}.`,
  };
}

export function attemptSetQpp(
  player: Entity,
  npc: Entity,
  config: Pick<LifeSimConfig, 'pairingMode'>,
  currentDay: number,
): { ok: true; entity: Entity; message: string } | { ok: false; message: string } {
  const rel = npc.relationship;
  if (!rel || !rel.met || rel.tier < 3) {
    return { ok: false, message: `Reach Bond Tier 3 with ${npc.name} before asking for a QPP.` };
  }
  if (rel.status === 'tense') {
    return { ok: false, message: `${npc.name} is tense right now. Repair things first.` };
  }
  if (rel.status === 'qpp') {
    return { ok: false, message: `${npc.name} is already your QPP.` };
  }
  if (rel.status === 'dating' || rel.status === 'partner') {
    return { ok: false, message: `You’re already romantically paired with ${npc.name}.` };
  }
  if (!player.lifeProfile || !npc.lifeProfile) {
    return { ok: false, message: 'Character profiles are missing.' };
  }
  const compat = checkPairingCompatibility(player.lifeProfile, npc.lifeProfile, config);
  if (!compat.qppAllowed) {
    return { ok: false, message: `QPP is unavailable for ${npc.name}.` };
  }
  const nextRel: RelationshipState = {
    ...rel,
    status: 'qpp',
    tensionReason: undefined,
    milestones: [
      ...(rel.milestones ?? []),
      { id: `ms_${npc.id}_qpp_${currentDay}`, tier: rel.tier, day: currentDay, label: 'Became Queerplatonic Partners (QPP)' },
    ],
  };
  return {
    ok: true,
    entity: { ...npc, relationship: nextRel },
    message: `${npc.name} accepted — you’re now QPP.`,
  };
}

export function stayPlatonic(
  npc: Entity,
  currentDay: number,
): { ok: true; entity: Entity; message: string } | { ok: false; message: string } {
  const rel = npc.relationship;
  if (!rel || !rel.met) {
    return { ok: false, message: `Meet ${npc.name} first.` };
  }
  if (rel.status === 'tense') {
    return { ok: false, message: `${npc.name} is tense right now. Apologize / talk it out first.` };
  }
  if (rel.status === 'platonic') {
    return { ok: false, message: `${npc.name} is already set to Stay Friends.` };
  }
  const nextRel: RelationshipState = {
    ...rel,
    status: 'platonic',
    tensionReason: undefined,
    milestones: [
      ...(rel.milestones ?? []),
      { id: `ms_${npc.id}_platonic_${currentDay}`, tier: rel.tier, day: currentDay, label: 'Kept bond platonic (zero penalty)' },
    ],
  };
  return {
    ok: true,
    entity: { ...npc, relationship: nextRel },
    message: `${npc.name} respects keeping things platonic — Bond stays untouched at ${rel.bond}.`,
  };
}

export function apologizeToNpc(
  npc: Entity,
  lifeSim: LifeSimState,
): { ok: true; entity: Entity; delta: number; message: string } | { ok: false; message: string } {
  const rel = npc.relationship;
  if (!rel || rel.status !== 'tense') {
    return { ok: false, message: `${npc.name} isn’t tense right now.` };
  }
  const restoredStatus: RelationshipStatus =
    rel.previousRomanticStatus ??
    (rel.tier >= 3 ? 'close_friend' : rel.tier === 2 ? 'friend' : 'acquaintance');
  const baseRel: RelationshipState = {
    ...rel,
    status: restoredStatus,
    previousRomanticStatus: undefined,
    tensionReason: undefined,
  };
  const outcome = applyBondDelta(baseRel, 15, {
    pace: lifeSim.config.bondPace,
    currentDay: lifeSim.day,
    source: 'apologize',
  });
  return {
    ok: true,
    entity: { ...npc, relationship: outcome.relationship },
    delta: outcome.appliedDelta,
    message: `You talked things through with ${npc.name}. Tension cleared (+${outcome.appliedDelta} Bond).`,
  };
}

export interface AdvisePromptDef {
  id: string;
  prompt: string;
  choices: [
    { id: string; label: string; aligned: boolean; reply: string },
    { id: string; label: string; aligned: boolean; reply: string },
  ];
}

const ADVISE_PROMPTS: Record<string, AdvisePromptDef[]> = {
  sol_mika: [
    {
      id: 'mika_1',
      prompt: 'Thinking of adding a new seasonal syrup to the board. What should win?',
      choices: [
        { id: 'a', label: 'Honey & toasted sea salt', aligned: true, reply: 'Oh, you actually get this place. I’m writing that on the chalkboard first.' },
        { id: 'b', label: 'Triple-shot straight espresso', aligned: false, reply: 'Brutal — maybe just for the morning regulars, haha.' },
      ],
    },
    {
      id: 'mika_2',
      prompt: 'My closing playlist keeps putting half the café to sleep.',
      choices: [
        { id: 'a', label: 'Swap in breezy acoustic indie', aligned: true, reply: 'Yes! Warm without making me drop a mug.' },
        { id: 'b', label: 'Turn off music entirely', aligned: false, reply: 'Too quiet, I’d hear every espresso steam sigh.' },
      ],
    },
  ],
  sol_ren: [
    {
      id: 'ren_1',
      prompt: 'Someone donated a box of dog-eared coastal maps with pencil notes in the margins.',
      choices: [
        { id: 'a', label: 'Archive them together, notes included', aligned: true, reply: 'Good. The notes are half the story.' },
        { id: 'b', label: 'Erase the notes and sell them clean', aligned: false, reply: 'Efficient, though a little tragic.' },
      ],
    },
    {
      id: 'ren_2',
      prompt: 'Rainy afternoon lull — what should go in the window display?',
      choices: [
        { id: 'a', label: 'Quiet essays and a cedar candle', aligned: true, reply: 'Agreed. Gives people a reason to step inside.' },
        { id: 'b', label: 'A giant discount neon banner', aligned: false, reply: '…Perhaps next century.' },
      ],
    },
  ],
  sol_noa: [
    {
      id: 'noa_1',
      prompt: 'The boardwalk planter keeps getting hit by salt wind.',
      choices: [
        { id: 'a', label: 'Switch to hardy sea-lavender', aligned: true, reply: 'Exactly what I was hoping you’d say — tough and smells great.' },
        { id: 'b', label: 'Try delicate glasshouse orchids', aligned: false, reply: 'Bold! They’d give us about forty-eight hours of glory.' },
      ],
    },
    {
      id: 'noa_2',
      prompt: 'Low tide’s right after work. Do you chase the quiet cove or the crowds?',
      choices: [
        { id: 'a', label: 'Quiet cove with a notebook', aligned: true, reply: 'My kind of answer. You see twice as much when it’s calm.' },
        { id: 'b', label: 'Main pier festival rush', aligned: false, reply: 'Fair — sometimes noise is fun too.' },
      ],
    },
  ],
  sol_devon: [
    {
      id: 'devon_1',
      prompt: 'Half the morning swim lane cancelled because of drizzle.',
      choices: [
        { id: 'a', label: 'Turn it into a relaxed stretch & guitar session', aligned: true, reply: 'Ha, now you’re talking. No point forcing misery.' },
        { id: 'b', label: 'Double the sprint laps anyway', aligned: false, reply: 'Respect the grit, even if nobody shows up for it.' },
      ],
    },
    {
      id: 'devon_2',
      prompt: 'I’m stuck on a bridge chord for the pier set.',
      choices: [
        { id: 'a', label: 'Keep it simple and let the rhythm breathe', aligned: true, reply: 'Solid reminder. I always overthink the third verse.' },
        { id: 'b', label: 'Stack three key changes in a row', aligned: false, reply: 'Chaos! I like the ambition, though.' },
      ],
    },
  ],
};

const GENERIC_ADVISE_PROMPTS: AdvisePromptDef[] = [
  {
    id: 'gen_1',
    prompt: 'Long day ahead. Do you knock out the hardest errand first or warm up slowly?',
    choices: [
      { id: 'a', label: 'Warm up with a calm routine', aligned: true, reply: 'Honestly, that sounds way kinder on the brain.' },
      { id: 'b', label: 'Sprint the hardest thing immediately', aligned: false, reply: 'Bold — I admire the momentum.' },
    ],
  },
  {
    id: 'gen_2',
    prompt: 'If we had a free evening in town, what’s the move?',
    choices: [
      { id: 'a', label: 'Harbor walk and warm drinks', aligned: true, reply: 'Simple and good. Can’t beat that.' },
      { id: 'b', label: 'Stay in and rearrange the shelves', aligned: false, reply: 'Productive, at least!' },
    ],
  },
];

export function getDailyAdvisePrompt(entity: Entity, day: number): AdvisePromptDef {
  const pool = ADVISE_PROMPTS[entity.id] ?? GENERIC_ADVISE_PROMPTS;
  const idx = Math.abs(Math.floor(day) - 1) % pool.length;
  return pool[idx];
}

export function answerAdvise(
  entity: Entity,
  choiceId: string,
  lifeSim: LifeSimState,
):
  | { ok: true; entity: Entity; aligned: boolean; delta: number; reply: string; message: string }
  | { ok: false; message: string } {
  const rel = entity.relationship ?? createInitialRelationship({ met: true });
  if (rel.dailyAdviseDone) {
    return { ok: false, message: `You already chatted with ${entity.name} for Advise today.` };
  }
  const prompt = getDailyAdvisePrompt(entity, lifeSim.day);
  const choice = prompt.choices.find((c) => c.id === choiceId);
  if (!choice) {
    return { ok: false, message: 'Pick one of the two replies.' };
  }
  const baseDelta = choice.aligned ? 20 : 10;
  const metRel: RelationshipState = {
    ...rel,
    met: true,
    status: rel.status === 'unmet' ? 'acquaintance' : rel.status,
    lastMetDay: lifeSim.day,
  };
  const outcome = applyBondDelta(metRel, baseDelta, {
    pace: lifeSim.config.bondPace,
    currentDay: lifeSim.day,
    source: 'advise',
  });
  const nextRel: RelationshipState = {
    ...outcome.relationship,
    dailyAdviseDone: true,
    adviseSeenIds: Array.from(new Set([...(rel.adviseSeenIds ?? []), prompt.id])),
  };
  return {
    ok: true,
    entity: { ...entity, relationship: nextRel },
    aligned: choice.aligned,
    delta: outcome.appliedDelta,
    reply: choice.reply,
    message: `${entity.name}: “${choice.reply}” (+${outcome.appliedDelta} Bond${nextRel.ready && !rel.ready ? ' · READY!' : ''})`,
  };
}

export function meetNpc(entity: Entity, currentDay: number): Entity {
  const rel = entity.relationship ?? createInitialRelationship({ met: false });
  if (rel.met) return entity;
  return {
    ...entity,
    relationship: {
      ...rel,
      met: true,
      status: rel.status === 'unmet' ? 'acquaintance' : rel.status,
      lastMetDay: currentDay,
      milestones: [
        ...(rel.milestones ?? []),
        { id: `ms_${entity.id}_met`, tier: 0, day: currentDay, label: 'First met' },
      ],
    },
  };
}

/** Resets daily caps on sleep rollover with ZERO idle decay. */
export function getTier5KeepsakeAndTitle(entity: Entity, status: RelationshipStatus): {
  id: string;
  name: string;
  description: string;
  titleUnlocked: string;
} {
  const byId: Record<string, { name: string; description: string; platonicTitle: string; romanticTitle: string; qppTitle: string }> = {
    sol_mika: {
      name: 'Brass Espresso Tamper (Engraved)',
      description: 'Mika’s spare cafe tamper etched with the date you first closed Beacon Roast together.',
      platonicTitle: 'First Pour Regular',
      romanticTitle: 'Mika’s Morning Light',
      qppTitle: 'Beacon Roast Partner',
    },
    sol_ren: {
      name: 'Annotated Harbor Atlas',
      description: 'A stitched pocket map filled with Ren’s quiet pencil notes and rainy-day routes.',
      platonicTitle: 'Keeper of Margins',
      romanticTitle: 'Ren’s Favorite Page',
      qppTitle: 'Saltwind Archivist',
    },
    sol_noa: {
      name: 'Pressed Sea-Lavender Glass Tile',
      description: 'Tide-worn sea glass and lavender sealed inside a cedar frame from Noa.',
      platonicTitle: 'Low-Tide Steward',
      romanticTitle: 'Noa’s Safe Harbor',
      qppTitle: 'Breakwater Companion',
    },
    sol_devon: {
      name: 'Carved Cedar Guitar Pick',
      description: 'Devon’s lucky pier-set pick wrapped in weathered sail twine.',
      platonicTitle: 'Pier Encore Crew',
      romanticTitle: 'Devon’s Closing Chord',
      qppTitle: 'Seawall Co-Pilot',
    },
  };
  const custom = byId[entity.id];
  const firstName = entity.name.split(' ')[0];
  if (custom) {
    return {
      id: `ks_${entity.id}_t5`,
      name: custom.name,
      description: custom.description,
      titleUnlocked:
        status === 'partner' || status === 'dating'
          ? custom.romanticTitle
          : status === 'qpp'
            ? custom.qppTitle
            : custom.platonicTitle,
    };
  }
  return {
    id: `ks_${entity.id}_t5`,
    name: `${firstName}’s Harbor Token`,
    description: `A small handmade keepsake marking Tier 5 trust with ${entity.name}.`,
    titleUnlocked:
      status === 'partner' || status === 'dating'
        ? `${firstName}’s Constant`
        : status === 'qpp'
          ? `${firstName}’s Anchor`
          : `Trusted by ${firstName}`,
  };
}

export function resetDailyRelationships(state: GameStateSnapshot): GameStateSnapshot {
  if (!state.lifeSim) return state;
  const nextEntities: Record<string, Entity> = { ...state.entities };
  for (const [id, ent] of Object.entries(state.entities)) {
    if (ent.isPlayer || !ent.relationship) continue;
    nextEntities[id] = {
      ...ent,
      relationship: {
        ...ent.relationship,
        dailyBondGain: 0,
        dailyGiftGiven: false,
        dailyAdviseDone: false,
      },
    };
  }
  return { ...state, entities: nextEntities };
}
