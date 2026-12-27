import { BountyObjectiveType, BountyQuest, WorldPack } from '../types/game';

/**
 * Generates initial or refreshed repeatable contracts from world pack templates.
 * Active / completed (not yet turned in) contracts are preserved across daily resets.
 */
export function refreshBountyBoard(
  existing: BountyQuest[],
  pack: WorldPack,
  currentDay: number,
  nextIdCounter: number,
): { bounties: BountyQuest[]; nextIdCounter: number } {
  const kept = existing.filter((b) => b.status === 'active' || b.status === 'completed');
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
    if (quest.objectiveType !== eventType || quest.targetId !== targetId) return quest;

    const newProgress = Math.min(quest.requiredCount, quest.progress + amount);
    if (newProgress === quest.progress) return quest;

    const nowDone = newProgress >= quest.requiredCount;
    if (nowDone) {
      updates.push(`[Quest Ready] ${quest.title} (${newProgress}/${quest.requiredCount}) — turn in at Guild Hall!`);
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
