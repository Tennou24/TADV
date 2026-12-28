import {
  BountyObjectiveType,
  BountyQuest,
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
  let accepted: BountyQuest | null = null;
  const next = bounties.map((q) => {
    if (q.id === questId && q.status === 'available') {
      accepted = { ...q, status: 'active' };
      return accepted;
    }
    return q;
  });
  return { bounties: next, accepted };
}
