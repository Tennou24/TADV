import { CombatState, Entity, GambitRule, RangeBandOrder, SkillDef, WorldPack } from '../types/game';
import { Ruleset } from '../types/ruleset';
import { getTreeSkillDef } from './skillTree';

export type GambitDecision =
  | { kind: 'skill'; skill: SkillDef; targetId: string; ruleLabel: string }
  | { kind: 'basic_attack'; targetId: string; ruleLabel: string }
  | { kind: 'guard'; ruleLabel: string }
  | { kind: 'advance'; targetId?: string; ruleLabel: string };

function getSkill(pack: WorldPack, actor: Entity, skillId: string): SkillDef | undefined {
  return getTreeSkillDef(actor, skillId) ?? pack.skills.find((s) => s.id === skillId);
}

function hpPct(entity: Entity): number {
  const max = Math.max(1, entity.derived.max_hp ?? 1);
  return (entity.pools.hp / max) * 100;
}

function getEffectiveRange(
  actorBand: 'Melee' | 'Close' | 'Far',
  targetBand: 'Melee' | 'Close' | 'Far',
): 'Melee' | 'Close' | 'Far' {
  const maxRank = Math.max(RangeBandOrder[actorBand], RangeBandOrder[targetBand]);
  return maxRank === 0 ? 'Melee' : maxRank === 1 ? 'Close' : 'Far';
}

function canRangeReach(
  skillOrWeaponRange: 'Melee' | 'Close' | 'Far' | 'Self' | 'AnyAlly',
  actorBand: 'Melee' | 'Close' | 'Far',
  targetBand: 'Melee' | 'Close' | 'Far',
): boolean {
  if (skillOrWeaponRange === 'Self' || skillOrWeaponRange === 'AnyAlly' || skillOrWeaponRange === 'Far') {
    return true;
  }
  const dist = RangeBandOrder[getEffectiveRange(actorBand, targetBand)];
  return dist <= RangeBandOrder[skillOrWeaponRange];
}

function pickHighestThreatEnemy(combat: CombatState, actorId: string): Entity | undefined {
  const living = Object.values(combat.enemies).filter((e) => !e.dead);
  if (living.length === 0) return undefined;
  living.sort((a, b) => {
    const ta = combat.threat[a.id]?.[actorId] ?? 0;
    const tb = combat.threat[b.id]?.[actorId] ?? 0;
    if (tb !== ta) return tb - ta;
    return a.id.localeCompare(b.id);
  });
  return living[0];
}

function isTauntStatus(key: string, ruleset?: Ruleset): boolean {
  if (ruleset) {
    return Boolean(ruleset.statusEffects.find((s) => s.key === key)?.forcesTargetSource);
  }
  return key === 'taunted';
}

function isSilenceStatus(key: string, ruleset?: Ruleset): boolean {
  if (ruleset) {
    return Boolean(ruleset.statusEffects.find((s) => s.key === key)?.blocksSkills);
  }
  return key === 'silenced';
}

function hasDamageReductionStatus(entity: Entity, ruleset?: Ruleset): boolean {
  if (ruleset) {
    return entity.statuses.some((s) => {
      const def = ruleset.statusEffects.find((d) => d.key === s.key);
      return def?.damageTakenMult !== undefined && def.damageTakenMult < 1;
    });
  }
  return entity.statuses.some((s) => s.key === 'shielded' || s.key === 'guarding');
}

function pickUnfocusedEnemy(combat: CombatState, actorId: string, ruleset?: Ruleset): Entity | undefined {
  const living = Object.values(combat.enemies).filter((e) => !e.dead);
  const unfocused = living.filter((enemy) => {
    const alreadyTauntedBySelf = enemy.statuses.some((s) => isTauntStatus(s.key, ruleset) && s.sourceId === actorId);
    if (alreadyTauntedBySelf) return false;
    const table = combat.threat[enemy.id] ?? {};
    const myThreat = table[actorId] ?? 0;
    const maxOther = Math.max(
      0,
      ...Object.entries(table)
        .filter(([id]) => id !== actorId)
        .map(([, v]) => v),
    );
    return myThreat <= maxOther;
  });
  if (unfocused.length > 0) {
    unfocused.sort((a, b) => b.pools.hp - a.pools.hp);
    return unfocused[0];
  }
  return undefined;
}

function matchesCondition(
  rule: GambitRule,
  actor: Entity,
  allies: Entity[],
  combat: CombatState,
  ruleset?: Ruleset,
): boolean {
  const c = rule.condition;
  switch (c.type) {
    case 'self_hp_below_pct':
      if (c.unlessStatus && actor.statuses.some((s) => s.key === c.unlessStatus)) return false;
      return hpPct(actor) < c.pct;
    case 'any_ally_downed':
      return allies.some((a) => a.downed && !a.dead);
    case 'ally_hp_below_pct':
      return allies.some((a) => !a.dead && !a.downed && hpPct(a) < c.pct);
    case 'allies_below_pct_count':
      return allies.filter((a) => !a.dead && !a.downed && hpPct(a) < c.pct).length >= c.count;
    case 'enemy_not_targeting_self':
      return pickUnfocusedEnemy(combat, actor.id, ruleset) !== undefined;
    case 'enemy_missing_status':
      return Object.values(combat.enemies).some(
        (e) => !e.dead && !e.statuses.some((s) => s.key === c.statusKey),
      );
    case 'always':
      return true;
  }
}

export function evaluateCompanionGambit(
  actor: Entity,
  allies: Entity[],
  combat: CombatState,
  pack: WorldPack,
  ruleset?: Ruleset,
): GambitDecision {
  const actorSlot = combat.turnOrder.find((s) => s.entityId === actor.id);
  const actorBand = actorSlot?.band ?? actor.defaultBand;
  const livingEnemies = Object.values(combat.enemies).filter((e) => !e.dead);
  if (livingEnemies.length === 0) return { kind: 'guard', ruleLabel: 'No enemies' };

  const sortedAllies = allies
    .filter((a) => !a.dead && !a.downed)
    .sort((a, b) => hpPct(a) - hpPct(b));
  const downedAlly = allies.find((a) => a.downed && !a.dead);
  const isSilenced = actor.statuses.some((s) => isSilenceStatus(s.key, ruleset));

  const equippedIds = actor.equippedSkillIds?.length ? actor.equippedSkillIds : actor.skillIds;
  const readyEquipped = isSilenced
    ? []
    : equippedIds
        .map((id) => getSkill(pack, actor, id))
        .filter((s): s is SkillDef => Boolean(s && (actor.cooldowns[s.id] ?? 0) <= 0 && actor.pools.mp >= s.mpCost));

  // Explicit gambit rules take priority
  for (const rule of actor.gambits) {
    if (!rule.enabled) continue;
    if (!matchesCondition(rule, actor, allies, combat, ruleset)) continue;

    if (rule.action.type === 'guard') {
      return { kind: 'guard', ruleLabel: rule.label };
    }
    if (rule.action.type === 'advance') {
      if (actorBand !== 'Melee') return { kind: 'advance', ruleLabel: rule.label };
      continue;
    }

    if (rule.action.type === 'basic_attack') {
      const target =
        rule.action.target === 'lowest_hp_enemy'
          ? [...livingEnemies].sort((a, b) => a.pools.hp - b.pools.hp)[0]
          : pickHighestThreatEnemy(combat, actor.id);
      if (!target) continue;
      const weapon = actor.equipment.weapon
        ? pack.items.find((i) => i.id === actor.equipment.weapon)
        : undefined;
      const weaponRange = weapon?.weaponRange ?? 'Melee';
      const targetBand = combat.turnOrder.find((s) => s.entityId === target.id)?.band ?? target.defaultBand;
      if (!canRangeReach(weaponRange, actorBand, targetBand)) {
        return { kind: 'advance', targetId: target.id, ruleLabel: `${rule.label} (close in)` };
      }
      return { kind: 'basic_attack', targetId: target.id, ruleLabel: rule.label };
    }

    if (rule.action.type === 'skill') {
      const skill = getSkill(pack, actor, rule.action.skillId);
      if (!skill) continue;
      if (skill.mpCost > 0 && isSilenced) continue;
      if ((actor.cooldowns[skill.id] ?? 0) > 0) continue;
      if (actor.pools.mp < skill.mpCost) continue;

      let targetId: string | undefined;
      switch (rule.action.target) {
        case 'self':
          targetId = actor.id;
          break;
        case 'downed_ally':
          targetId = downedAlly?.id;
          break;
        case 'lowest_ally':
          targetId = sortedAllies[0]?.id;
          break;
        case 'all_allies':
          targetId = actor.id;
          break;
        case 'all_enemies':
          targetId = livingEnemies[0]?.id;
          break;
        case 'unfocused_enemy':
          targetId = pickUnfocusedEnemy(combat, actor.id, ruleset)?.id;
          break;
        case 'highest_threat_enemy':
          targetId = pickHighestThreatEnemy(combat, actor.id)?.id;
          break;
      }

      if (!targetId) continue;

      if (skill.targetType === 'single_enemy') {
        const targetSlot = combat.turnOrder.find((s) => s.entityId === targetId);
        const targetBand = targetSlot?.band ?? 'Melee';
        if (!canRangeReach(skill.range, actorBand, targetBand)) {
          return { kind: 'advance', targetId, ruleLabel: `${rule.label} (closing range)` };
        }
      }

      return { kind: 'skill', skill, targetId, ruleLabel: rule.label };
    }
  }

  // Dynamic equipped skill tree fallback evaluation (revives -> heal -> taunt -> buff -> debuff -> AoE -> best attack)
  if (readyEquipped.length > 0) {
    if (downedAlly) {
      const rev = readyEquipped.find((s) => s.revivesDowned && (s.targetType === 'single_ally' || s.targetType === 'all_allies'));
      if (rev) return { kind: 'skill', skill: rev, targetId: downedAlly.id, ruleLabel: `Auto: ${rev.name}` };
    }
    const lowest = sortedAllies[0];
    if (lowest && hpPct(lowest) < 60) {
      const heal = readyEquipped.find((s) => s.tag === 'heal' && (s.targetType === 'single_ally' || s.targetType === 'all_allies'));
      if (heal) return { kind: 'skill', skill: heal, targetId: lowest.id, ruleLabel: `Auto: ${heal.name}` };
    }
    if (actor.role === 'Tank') {
      const unfocused = pickUnfocusedEnemy(combat, actor.id, ruleset);
      if (unfocused) {
        const taunt = readyEquipped.find(
          (s) => s.tag === 'taunt' || Boolean(s.applyStatus && isTauntStatus(s.applyStatus.key, ruleset)),
        );
        if (taunt) return { kind: 'skill', skill: taunt, targetId: unfocused.id, ruleLabel: `Auto: ${taunt.name}` };
      }
      if (hpPct(actor) < 50 && !hasDamageReductionStatus(actor, ruleset)) {
        const defBuff = readyEquipped.find((s) => s.targetType === 'self' && s.tag === 'buff');
        if (defBuff) return { kind: 'skill', skill: defBuff, targetId: actor.id, ruleLabel: `Auto: ${defBuff.name}` };
      }
    }
    const primary = pickHighestThreatEnemy(combat, actor.id) ?? livingEnemies[0];
    if (livingEnemies.length >= 2) {
      const aoe = readyEquipped.find((s) => s.targetType === 'all_enemies');
      if (aoe) return { kind: 'skill', skill: aoe, targetId: primary.id, ruleLabel: `Auto: ${aoe.name}` };
    }
    const primarySlot = combat.turnOrder.find((s) => s.entityId === primary.id);
    const reachableAttacks = readyEquipped
      .filter((s) => s.targetType === 'single_enemy' && (s.tag === 'attack' || s.tag === 'debuff') && canRangeReach(s.range, actorBand, primarySlot?.band ?? 'Melee'))
      .sort((a, b) => (b.damageMult ?? 1) - (a.damageMult ?? 1));
    if (reachableAttacks[0]) {
      return { kind: 'skill', skill: reachableAttacks[0], targetId: primary.id, ruleLabel: `Auto: ${reachableAttacks[0].name}` };
    }
  }

  // Fallback: basic attack primary target (or advance if melee weapon is out of reach)
  const fallbackTarget = pickHighestThreatEnemy(combat, actor.id) ?? livingEnemies[0];
  const weapon = pack.items.find((i) => i.id === actor.equipment.weapon);
  const weaponRange = weapon?.weaponRange ?? 'Melee';
  const targetSlot = combat.turnOrder.find((s) => s.entityId === fallbackTarget.id);
  if (!canRangeReach(weaponRange, actorBand, targetSlot?.band ?? 'Melee')) {
    return { kind: 'advance', targetId: fallbackTarget.id, ruleLabel: 'Closing to melee range' };
  }
  return { kind: 'basic_attack', targetId: fallbackTarget.id, ruleLabel: 'Fallback attack' };
}
