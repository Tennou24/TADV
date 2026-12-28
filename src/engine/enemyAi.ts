import {
  CombatState,
  EnemyArchetype,
  EnemyTelegraph,
  Entity,
  GameStateSnapshot,
  RangeBandOrder,
  SkillDef,
  WorldPack,
} from '../types/game';
import { Ruleset } from '../types/ruleset';

export type EnemyAiDecision =
  | { kind: 'phase_shift_and_continue' }
  | { kind: 'interrupt_telegraph'; skillName: string }
  | { kind: 'start_telegraph'; telegraph: EnemyTelegraph }
  | { kind: 'fire_telegraph'; skill: SkillDef; targetId: string }
  | { kind: 'skill'; skill: SkillDef; targetId: string }
  | { kind: 'attack'; targetId: string }
  | { kind: 'guard' }
  | { kind: 'move'; direction: 'advance' | 'retreat'; targetId?: string };

function hpPct(entity: Entity): number {
  return (entity.pools.hp / Math.max(1, entity.derived.max_hp ?? 1)) * 100;
}

function getEffectiveRange(
  a: 'Melee' | 'Close' | 'Far',
  b: 'Melee' | 'Close' | 'Far',
): 'Melee' | 'Close' | 'Far' {
  const rank = Math.max(RangeBandOrder[a], RangeBandOrder[b]);
  return rank === 0 ? 'Melee' : rank === 1 ? 'Close' : 'Far';
}

function canReach(
  range: 'Melee' | 'Close' | 'Far' | 'Self' | 'AnyAlly',
  actorBand: 'Melee' | 'Close' | 'Far',
  targetBand: 'Melee' | 'Close' | 'Far',
): boolean {
  if (range === 'Self' || range === 'AnyAlly' || range === 'Far') return true;
  return RangeBandOrder[getEffectiveRange(actorBand, targetBand)] <= RangeBandOrder[range];
}

function getStatusDefLocal(ruleset: Ruleset, key: string) {
  return ruleset.statusEffects.find((s) => s.key === key);
}

function isSilenced(enemy: Entity, ruleset: Ruleset): boolean {
  return enemy.statuses.some((st) => Boolean(getStatusDefLocal(ruleset, st.key)?.blocksSkills));
}

function hasDamageReductionBuff(entity: Entity, ruleset: Ruleset): boolean {
  return entity.statuses.some((st) => {
    const def = getStatusDefLocal(ruleset, st.key);
    return def?.damageTakenMult !== undefined && def.damageTakenMult < 1;
  });
}

function resolveSkill(pack: WorldPack, combat: CombatState, skillId: string): SkillDef | undefined {
  return combat.battleSkills?.[skillId] ?? pack.skills.find((s) => s.id === skillId);
}

function pickLivingTarget(
  state: GameStateSnapshot,
  enemy: Entity,
  archetype: EnemyArchetype,
  ruleset: Ruleset,
  threatTarget?: Entity,
): Entity | undefined {
  const livingParty = state.partyIds
    .map((id) => state.entities[id])
    .filter((e): e is Entity => Boolean(e && !e.dead && !e.downed));
  if (livingParty.length === 0) return undefined;

  // Control statuses with forcesTargetSource ALWAYS force focus on the source entity
  const taunt = enemy.statuses.find(
    (s) => s.sourceId && Boolean(getStatusDefLocal(ruleset, s.key)?.forcesTargetSource),
  );
  if (taunt?.sourceId) {
    const taunter = livingParty.find((p) => p.id === taunt.sourceId);
    if (taunter) return taunter;
  }

  // Skirmishers hunt exposed (damageTakenMult > 1 / marked) or lowest-HP party members
  if (archetype === 'skirmisher') {
    const exposed = livingParty.filter((p) =>
      p.statuses.some((s) => {
        const def = getStatusDefLocal(ruleset, s.key);
        return def?.damageTakenMult !== undefined && def.damageTakenMult > 1;
      }),
    );
    const pool = exposed.length > 0 ? exposed : livingParty;
    return [...pool].sort((a, b) => a.pools.hp - b.pools.hp)[0];
  }

  return threatTarget ?? livingParty[0];
}

export function shouldTriggerPhaseShift(enemy: Entity, combat: CombatState): boolean {
  if (enemy.threatTier !== 'boss' && enemy.threatTier !== 'overwhelming') return false;
  if (combat.enemyPhaseShifted?.[enemy.id]) return false;
  return !enemy.dead && hpPct(enemy) <= 50;
}

export function evaluateEnemyTurn(params: {
  state: GameStateSnapshot;
  enemy: Entity;
  combat: CombatState;
  ruleset: Ruleset;
  pack: WorldPack;
  threatTarget?: Entity;
  weaponRange: 'Melee' | 'Close' | 'Far';
}): EnemyAiDecision {
  const { state, enemy, combat, ruleset, pack, threatTarget, weaponRange } = params;
  const archetype: EnemyArchetype = enemy.archetype ?? 'bruiser';
  const enemySlot = combat.turnOrder.find((s) => s.entityId === enemy.id);
  const enemyBand = enemySlot?.band ?? enemy.defaultBand ?? 'Melee';
  const silenced = isSilenced(enemy, ruleset);

  const livingEnemyAllies = Object.values(combat.enemies).filter((e) => !e.dead);
  const primaryTarget = pickLivingTarget(state, enemy, archetype, ruleset, threatTarget);
  if (!primaryTarget) return { kind: 'guard' };

  const targetSlot = combat.turnOrder.find((s) => s.entityId === primaryTarget.id);
  const targetBand = targetSlot?.band ?? 'Melee';

  // Active telegraph check (boss/overwhelming)
  const activeTelegraph = combat.enemyTelegraphs?.[enemy.id];
  if (activeTelegraph) {
    const isStunned = enemy.statuses.some((s) => {
      const def = getStatusDefLocal(ruleset, s.key);
      return Boolean(def?.skipsTurn && def.kind !== 'downed');
    });
    if (isStunned) {
      return { kind: 'interrupt_telegraph', skillName: activeTelegraph.skillName };
    }
    const teleSkill = resolveSkill(pack, combat, activeTelegraph.skillId);
    if (teleSkill && !silenced) {
      return {
        kind: 'fire_telegraph',
        skill: teleSkill,
        targetId: primaryTarget.id,
      };
    }
    return { kind: 'interrupt_telegraph', skillName: activeTelegraph.skillName };
  }

  // Gather all usable skills (respecting cooldown, MP, and silenced!)
  const readySkills = silenced
    ? []
    : enemy.skillIds
        .map((id) => resolveSkill(pack, combat, id))
        .filter((s): s is SkillDef => Boolean(s && (enemy.cooldowns[s.id] ?? 0) <= 0 && enemy.pools.mp >= s.mpCost));

  // Boss/Overwhelming periodic telegraph charge for AoE/signature ultimates
  if (
    (enemy.threatTier === 'boss' || enemy.threatTier === 'overwhelming') &&
    combat.round >= 2 &&
    !combat.enemyTelegraphs?.[enemy.id] &&
    !enemy.statuses.some((s) => s.key === 'charging')
  ) {
    const ultimate = readySkills.find((s) => s.targetType === 'all_enemies' || s.id.endsWith('_sig'));
    if (ultimate && (combat.round % 3 === 2 || hpPct(enemy) <= 50)) {
      return {
        kind: 'start_telegraph',
        telegraph: {
          skillId: ultimate.id,
          skillName: ultimate.name,
          targetId: primaryTarget.id,
          isAoe: ultimate.targetType === 'all_enemies',
          element: ultimate.element ?? enemy.element ?? 'fire',
          turnsRemaining: 1,
        },
      };
    }
  }

  // Archetype 1: Support (stays Far, heals wounded enemy allies, cleanses, buffs strongest ally)
  if (archetype === 'support') {
    if (enemyBand === 'Melee' && !enemySlot?.movedThisTurn) {
      return { kind: 'move', direction: 'retreat' };
    }
    const woundedAlly = [...livingEnemyAllies]
      .filter((e) => hpPct(e) < 65)
      .sort((a, b) => hpPct(a) - hpPct(b))[0];
    if (woundedAlly) {
      const healSkill = readySkills.find(
        (s) =>
          (s.targetType === 'single_ally' || s.targetType === 'all_allies') &&
          Boolean(s.healBase || s.healDice || s.tag === 'heal'),
      );
      if (healSkill) {
        return { kind: 'skill', skill: healSkill, targetId: woundedAlly.id };
      }
    }
    const buffSkill = readySkills.find(
      (s) => (s.targetType === 'single_ally' || s.targetType === 'all_allies') && s.tag === 'buff',
    );
    if (buffSkill) {
      const strongest = [...livingEnemyAllies]
        .filter((e) => !e.statuses.some((st) => st.key === buffSkill.applyStatus?.key))
        .sort((a, b) => (b.derived.atk ?? 0) + (b.derived.mag ?? 0) - ((a.derived.atk ?? 0) + (a.derived.mag ?? 0)))[0];
      if (strongest) {
        return { kind: 'skill', skill: buffSkill, targetId: strongest.id };
      }
    }
  }

  // Archetype 2: Tank (holds Melee, guards/shields below 55% HP, disrupts with debuffs)
  if (archetype === 'tank') {
    if (hpPct(enemy) < 55 && !hasDamageReductionBuff(enemy, ruleset)) {
      const shieldSkill = readySkills.find((s) => {
        if (s.targetType !== 'self') return false;
        if (s.tag === 'buff') return true;
        const statusDef = s.applyStatus ? getStatusDefLocal(ruleset, s.applyStatus.key) : undefined;
        return statusDef?.damageTakenMult !== undefined && statusDef.damageTakenMult < 1;
      });
      if (shieldSkill) return { kind: 'skill', skill: shieldSkill, targetId: enemy.id };
      return { kind: 'guard' };
    }
    if (!canReach(weaponRange, enemyBand, targetBand) && !enemySlot?.movedThisTurn) {
      return { kind: 'move', direction: 'advance', targetId: primaryTarget.id };
    }
  }

  // Archetype 3: Caster (retreats to Far if engaged in Melee)
  if (archetype === 'caster' && enemyBand === 'Melee' && !enemySlot?.movedThisTurn) {
    return { kind: 'move', direction: 'retreat' };
  }

  // Archetype 4: Bruiser / Beast self-buff or enrage check below 40% HP
  if ((archetype === 'bruiser' || archetype === 'beast') && hpPct(enemy) < 40) {
    const buffSelf = readySkills.find((s) => s.targetType === 'self' && !enemy.statuses.some((st) => st.key === s.applyStatus?.key));
    if (buffSelf) return { kind: 'skill', skill: buffSelf, targetId: enemy.id };
  }

  // Pick best offensive/debuff skill that fits the enemy's range
  const offensiveSkill = readySkills.find((s) => {
    if (s.targetType === 'single_enemy') {
      return canReach(s.range, enemyBand, targetBand);
    }
    if (s.targetType === 'all_enemies') {
      return true;
    }
    if (s.targetType === 'self' && !enemy.statuses.some((st) => st.key === s.applyStatus?.key)) {
      return s.tag === 'buff';
    }
    return false;
  });

  if (offensiveSkill) {
    const tgtId = offensiveSkill.targetType === 'self' ? enemy.id : primaryTarget.id;
    return { kind: 'skill', skill: offensiveSkill, targetId: tgtId };
  }

  // Check if basic attack reaches
  if (canReach(weaponRange, enemyBand, targetBand)) {
    return { kind: 'attack', targetId: primaryTarget.id };
  }

  // If already moved this turn and still can't reach, guard instead of spinning
  if (enemySlot?.movedThisTurn) {
    return { kind: 'guard' };
  }

  return { kind: 'move', direction: 'advance', targetId: primaryTarget.id };
}
