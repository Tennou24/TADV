import {
  BountyObjectiveType,
  BountyQuest,
  ContractCategory,
  ContractDifficulty,
  StoryDirectorState,
  WorldPack,
} from '../types/game';

export const DEFAULT_STORY_DIRECTOR: StoryDirectorState = {
  pacing: 'balanced',
  proseLength: 'medium',
  dangerLevel: 'standard',
  tensionPhase: 'calm',
  turnsSinceArcBeat: 0,
  turnsSinceEncounter: 0,
  authorNote: '',
  pendingNudge: null,
};

/**
 * Deterministic reward calculation from party average level and contract difficulty.
 * Prevents LLM-supplied currency/XP inflation.
 */
export function computeContractRewards(
  partyAvgLevel: number,
  difficulty: ContractDifficulty = 'standard',
): { rewardGold: number; rewardXp: number } {
  const baseByDifficulty: Record<ContractDifficulty, { gold: number; xp: number }> = {
    minor: { gold: 25, xp: 45 },
    standard: { gold: 50, xp: 90 },
    major: { gold: 95, xp: 160 },
    elite: { gold: 160, xp: 260 },
  };
  const base = baseByDifficulty[difficulty] ?? baseByDifficulty.standard;
  const lvlScale = 1 + Math.max(0, Math.floor(partyAvgLevel) - 1) * 0.25;
  return {
    rewardGold: Math.max(5, Math.round((base.gold * lvlScale) / 5) * 5),
    rewardXp: Math.max(10, Math.round((base.xp * lvlScale) / 5) * 5),
  };
}

const CONTRACT_CATEGORY_ALIASES: Record<string, ContractCategory> = {
  hunt: 'hunt',
  bounty: 'hunt',
  bounties: 'hunt',
  combat: 'hunt',
  kill: 'hunt',
  slay: 'hunt',
  clear: 'hunt',
  eliminate: 'hunt',
  exterminate: 'hunt',
  investigate: 'investigate',
  investigation: 'investigate',
  search: 'investigate',
  probe: 'investigate',
  clue: 'investigate',
  mystery: 'investigate',
  recon: 'investigate',
  explore: 'investigate',
  exploration: 'investigate',
  scout: 'investigate',
  survey: 'investigate',
  track: 'investigate',
  deliver: 'deliver',
  delivery: 'deliver',
  courier: 'deliver',
  carry: 'deliver',
  transport: 'deliver',
  bring: 'deliver',
  smuggle: 'deliver',
  escort: 'escort',
  protect: 'escort',
  guard: 'escort',
  bodyguard: 'escort',
  rescue: 'escort',
  extract: 'escort',
  guide: 'escort',
  duel: 'duel',
  spar: 'duel',
  arena: 'duel',
  challenge: 'duel',
  fight: 'duel',
  brawl: 'duel',
  tournament: 'duel',
  gather: 'gather',
  collect: 'gather',
  fetch: 'gather',
  retrieve: 'gather',
  retrieval: 'gather',
  loot: 'gather',
  harvest: 'gather',
  craft: 'gather',
  acquire: 'gather',
  supply: 'gather',
  salvage: 'gather',
};

const OBJECTIVE_TYPE_MAP: Record<string, BountyObjectiveType> = {
  onmobkilled: 'onMobKilled',
  mob: 'onMobKilled',
  onmob: 'onMobKilled',
  onmobkill: 'onMobKilled',
  onenemykeywordkilled: 'onEnemyKeywordKilled',
  onenemykilled: 'onEnemyKeywordKilled',
  onkill: 'onEnemyKeywordKilled',
  kill: 'onEnemyKeywordKilled',
  kills: 'onEnemyKeywordKilled',
  defeat: 'onEnemyKeywordKilled',
  slay: 'onEnemyKeywordKilled',
  hunt: 'onEnemyKeywordKilled',
  combat: 'onEnemyKeywordKilled',
  oncombatwin: 'onEnemyKeywordKilled',
  enemy: 'onEnemyKeywordKilled',
  onitemlooted: 'onItemLooted',
  onitemcollected: 'onItemLooted',
  loot: 'onItemLooted',
  collect: 'onItemLooted',
  gather: 'onItemLooted',
  fetch: 'onItemLooted',
  retrieve: 'onItemLooted',
  item: 'onItemLooted',
  onnodeentered: 'onNodeEntered',
  onlocationentered: 'onNodeEntered',
  onvisited: 'onNodeEntered',
  node: 'onNodeEntered',
  visit: 'onNodeEntered',
  enter: 'onNodeEntered',
  explore: 'onNodeEntered',
  travel: 'onNodeEntered',
  reach: 'onNodeEntered',
  arrive: 'onNodeEntered',
  location: 'onNodeEntered',
  ondialogueflag: 'onDialogueFlag',
  ondialogue: 'onDialogueFlag',
  dialogue: 'onDialogueFlag',
  flag: 'onDialogueFlag',
  talk: 'onDialogueFlag',
  speak: 'onDialogueFlag',
  convince: 'onDialogueFlag',
  persuade: 'onDialogueFlag',
  negotiate: 'onDialogueFlag',
  onmilestone: 'onMilestone',
  oncomplete: 'onMilestone',
  milestone: 'onMilestone',
  deliver: 'onMilestone',
  escort: 'onMilestone',
  investigate: 'onMilestone',
  duel: 'onMilestone',
  story: 'onMilestone',
  quest: 'onMilestone',
  custom: 'onMilestone',
  event: 'onMilestone',
};

const CONTRACT_DIFFICULTY_ALIASES: Record<string, ContractDifficulty> = {
  minor: 'minor',
  trivial: 'minor',
  easy: 'minor',
  low: 'minor',
  simple: 'minor',
  small: 'minor',
  routine: 'minor',
  light: 'minor',
  standard: 'standard',
  normal: 'standard',
  medium: 'standard',
  med: 'standard',
  moderate: 'standard',
  average: 'standard',
  regular: 'standard',
  common: 'standard',
  default: 'standard',
  major: 'major',
  hard: 'major',
  difficult: 'major',
  high: 'major',
  tough: 'major',
  serious: 'major',
  heavy: 'major',
  dangerous: 'major',
  hardcore: 'major',
  elite: 'elite',
  deadly: 'elite',
  extreme: 'elite',
  boss: 'elite',
  epic: 'elite',
  legendary: 'elite',
  master: 'elite',
  mythic: 'elite',
  severe: 'elite',
  brutal: 'elite',
  'very hard': 'elite',
};

function firstNonEmptyString(...values: unknown[]): string | undefined {
  for (const v of values) {
    if (typeof v === 'string' && v.trim().length > 0) return v.trim();
  }
  return undefined;
}

function coerceClampedInt(val: unknown, min: number, max: number): number | undefined {
  const num =
    typeof val === 'number'
      ? val
      : typeof val === 'string' && val.trim().length > 0
        ? Number(val.trim())
        : NaN;
  if (!Number.isFinite(num)) return undefined;
  return Math.max(min, Math.min(max, Math.round(num)));
}

/**
 * Normalizes LLM-emitted contract fields before strict Zod validation so
 * null optionals, enum aliases, single-string keywords, or missing targetLabel
 * fallbacks don't cause valid contracts to be silently skipped.
 */
export function normalizeContractFields(
  raw: Record<string, unknown>,
  maxRequiredCount = 20,
  maxExpiresInDays = 60,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (v !== null && v !== undefined) out[k] = v;
  }

  const title = firstNonEmptyString(out.title, out.name, out.label);
  if (title) out.title = title;

  const targetLabel = firstNonEmptyString(out.targetLabel, out.target, out.objective, out.goal);
  const description = firstNonEmptyString(
    out.description,
    out.summary,
    out.details,
    out.brief,
    targetLabel,
    title,
  );
  if (description) out.description = description;
  if (targetLabel) {
    out.targetLabel = targetLabel;
  } else if (title) {
    out.targetLabel = title;
  } else if (description) {
    out.targetLabel = description;
  }

  if (typeof out.category === 'string') {
    const mapped = CONTRACT_CATEGORY_ALIASES[out.category.trim().toLowerCase()];
    if (mapped) out.category = mapped;
    else delete out.category;
  } else if ('category' in out) {
    delete out.category;
  }

  if (typeof out.objectiveType === 'string') {
    const key = out.objectiveType.trim().toLowerCase().replace(/[\s_-]+/g, '');
    const mapped = OBJECTIVE_TYPE_MAP[key];
    if (mapped) out.objectiveType = mapped;
    else delete out.objectiveType;
  } else if ('objectiveType' in out) {
    delete out.objectiveType;
  }

  if (typeof out.difficulty === 'string') {
    const mapped = CONTRACT_DIFFICULTY_ALIASES[out.difficulty.trim().toLowerCase()];
    if (mapped) out.difficulty = mapped;
    else delete out.difficulty;
  } else if ('difficulty' in out) {
    delete out.difficulty;
  }

  if (typeof out.matchKeywords === 'string') {
    const parts = out.matchKeywords
      .split(/[,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length > 0) out.matchKeywords = parts;
    else delete out.matchKeywords;
  } else if (Array.isArray(out.matchKeywords)) {
    const parts = out.matchKeywords
      .filter((s): s is string => typeof s === 'string')
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length > 0) out.matchKeywords = parts;
    else delete out.matchKeywords;
  } else if ('matchKeywords' in out) {
    delete out.matchKeywords;
  }

  if ('requiredCount' in out) {
    const count = coerceClampedInt(out.requiredCount, 1, maxRequiredCount);
    if (count !== undefined) out.requiredCount = count;
    else delete out.requiredCount;
  }

  if ('expiresInDays' in out) {
    const days = coerceClampedInt(out.expiresInDays, 1, maxExpiresInDays);
    if (days !== undefined) out.expiresInDays = days;
    else delete out.expiresInDays;
  }

  if ('giverName' in out) {
    const giver = typeof out.giverName === 'string' ? out.giverName.trim() : '';
    if (giver) out.giverName = giver;
    else delete out.giverName;
  }

  if ('autoAccept' in out && typeof out.autoAccept !== 'boolean') {
    if (out.autoAccept === 'true' || out.autoAccept === 'yes' || out.autoAccept === 1) {
      out.autoAccept = true;
    } else if (out.autoAccept === 'false' || out.autoAccept === 'no' || out.autoAccept === 0) {
      out.autoAccept = false;
    } else {
      delete out.autoAccept;
    }
  }

  return out;
}

export function expireOverdueContracts(
  bounties: BountyQuest[],
  currentDay: number,
): { bounties: BountyQuest[]; expired: string[] } {
  const expired: string[] = [];
  const next = bounties.filter((q) => {
    if (
      (q.status === 'available' || q.status === 'active') &&
      q.expiresOnDay !== undefined &&
      currentDay > q.expiresOnDay
    ) {
      expired.push(q.title);
      return false;
    }
    return true;
  });
  return { bounties: next, expired };
}

/**
 * Generates initial or refreshed repeatable contracts from world pack templates.
 * Active / completed (not yet turned in) and unexpired dynamic contracts are preserved across daily resets.
 */
export function refreshBountyBoard(
  existing: BountyQuest[],
  pack: WorldPack,
  currentDay: number,
  nextIdCounter: number,
): { bounties: BountyQuest[]; nextIdCounter: number } {
  const kept = existing.filter(
    (b) =>
      b.status === 'active' ||
      b.status === 'completed' ||
      (b.isDynamic && b.status === 'available' && (b.expiresOnDay === undefined || currentDay <= b.expiresOnDay)),
  );
  const activeTemplateIds = new Set(kept.map((b) => b.templateId));
  const completedOnceIds = new Set(
    existing
      .filter((b) => b.status === 'turned_in')
      .map((b) => b.templateId),
  );

  const nextBounties = [...kept];
  let counter = nextIdCounter;

  for (const tpl of pack.bountyTemplates) {
    if (activeTemplateIds.has(tpl.id)) continue;
    if (!tpl.repeatable && completedOnceIds.has(tpl.id)) continue;

    nextBounties.push({
      id: `q_${counter++}`,
      templateId: tpl.id,
      title: tpl.title,
      description: tpl.description,
      objectiveType: tpl.objectiveType,
      targetId: tpl.targetId,
      targetLabel: tpl.targetLabel,
      progress: 0,
      requiredCount: tpl.requiredCount,
      status: 'available',
      rewardGold: tpl.rewardGold,
      rewardXp: tpl.rewardXp,
      rewardItemId: tpl.rewardItemId,
      rewardItemQty: tpl.rewardItemQty,
      createdDay: currentDay,
    });
  }

  return { bounties: nextBounties, nextIdCounter: counter };
}

function matchesKeywordObjective(quest: BountyQuest, targetText: string): boolean {
  const hay = targetText.toLowerCase();
  const candidates = (quest.matchKeywords && quest.matchKeywords.length > 0
    ? quest.matchKeywords
    : [quest.targetId, quest.targetLabel]
  )
    .map((k) => k.trim().toLowerCase())
    .filter(Boolean);
  return candidates.some((kw) => hay.includes(kw));
}

export function applyQuestEventHook(
  bounties: BountyQuest[],
  eventType: BountyObjectiveType,
  targetId: string,
  amount = 1,
): { bounties: BountyQuest[]; updates: string[] } {
  if (amount <= 0) return { bounties, updates: [] };
  const updates: string[] = [];

  const next = bounties.map((quest) => {
    if (quest.status !== 'active') return quest;
    if (quest.objectiveType !== eventType) return quest;

    const matched =
      eventType === 'onEnemyKeywordKilled'
        ? matchesKeywordObjective(quest, targetId)
        : quest.targetId === targetId;
    if (!matched) return quest;

    const newProgress = Math.min(quest.requiredCount, quest.progress + amount);
    if (newProgress === quest.progress) return quest;

    const nowDone = newProgress >= quest.requiredCount;
    if (nowDone) {
      const turnInHint =
        quest.turnInMode === 'anywhere'
          ? 'turn in from Journal!'
          : quest.turnInMode === 'giver_node'
            ? `return to ${quest.giverName ?? 'the contract giver'} to turn in!`
            : 'turn in at a bounty board!';
      updates.push(`[Quest Ready] ${quest.title} (${newProgress}/${quest.requiredCount}) — ${turnInHint}`);
    } else {
      updates.push(`[Quest Updated] ${quest.title} (${newProgress}/${quest.requiredCount})`);
    }

    return {
      ...quest,
      progress: newProgress,
      status: nowDone ? ('completed' as const) : ('active' as const),
    };
  });

  return { bounties: next, updates };
}

export function acceptBounty(
  bounties: BountyQuest[],
  questId: string,
): { bounties: BountyQuest[]; accepted: BountyQuest | null } {
  const norm = questId.trim().toLowerCase();
  const target =
    bounties.find((q) => q.status === 'available' && q.id === questId) ??
    bounties.find((q) => q.status === 'available' && q.title.trim().toLowerCase() === norm);
  if (!target) return { bounties, accepted: null };
  let accepted: BountyQuest | null = null;
  const next = bounties.map((q) => {
    if (q.id === target.id && q.status === 'available') {
      accepted = { ...q, status: 'active' };
      return accepted;
    }
    return q;
  });
  return { bounties: next, accepted };
}
