import { Entity, ItemDef, WorldPack } from '../types/game';
import { Ruleset, StatusEffectDef } from '../types/ruleset';
import { applyRounding, evaluateExpression } from './expression';

export function getStatusDef(ruleset: Ruleset, key: string): StatusEffectDef | undefined {
  return ruleset.statusEffects.find((s) => s.key === key);
}

export function getItemDef(pack: WorldPack, itemId: string | null | undefined): ItemDef | undefined {
  if (!itemId) return undefined;
  return pack.items.find((i) => i.id === itemId);
}

export function getEffectiveAttributes(
  entity: Entity,
  ruleset: Ruleset,
  pack: WorldPack,
): Record<string, number> {
  const attrs: Record<string, number> = {};
  for (const attr of ruleset.attributes) {
    attrs[attr.key] = entity.baseAttributes[attr.key] ?? attr.defaultValue;
  }

  for (const slotKey of Object.keys(entity.equipment)) {
    const item = getItemDef(pack, entity.equipment[slotKey]);
    if (!item?.statModifiers) continue;
    for (const [key, mod] of Object.entries(item.statModifiers)) {
      if (key in attrs) {
        attrs[key] += mod;
      }
    }
  }

  for (const status of entity.statuses) {
    const def = getStatusDef(ruleset, status.key);
    if (!def?.statModifiers) continue;
    for (const [key, mod] of Object.entries(def.statModifiers)) {
      if (key in attrs) {
        attrs[key] += mod;
      }
    }
  }

  return attrs;
}

export function recalculateEntityDerived(
  entity: Entity,
  ruleset: Ruleset,
  pack: WorldPack,
  options: { fillPools?: boolean } = {},
): Entity {
  const effectiveAttrs = getEffectiveAttributes(entity, ruleset, pack);
  const vars: Record<string, number> = {
    level: entity.level,
    ...effectiveAttrs,
  };

  const derived: Record<string, number> = {};

  for (const statDef of ruleset.derivedStats) {
    let val = evaluateExpression(statDef.formula, vars);
    val = applyRounding(val, statDef.round);
    derived[statDef.key] = val;
    vars[statDef.key] = val;
  }

  // Apply non-attribute equipment modifiers (e.g., atk, def, max_hp, crit_threshold)
  for (const slotKey of Object.keys(entity.equipment)) {
    const item = getItemDef(pack, entity.equipment[slotKey]);
    if (!item?.statModifiers) continue;
    for (const [key, mod] of Object.entries(item.statModifiers)) {
      if (key in derived) {
        derived[key] += mod;
      }
    }
  }

  // Apply non-attribute status modifiers (e.g., Guarding +4 DEF, Blessed +3 ATK)
  for (const status of entity.statuses) {
    const def = getStatusDef(ruleset, status.key);
    if (!def?.statModifiers) continue;
    for (const [key, mod] of Object.entries(def.statModifiers)) {
      if (key in derived) {
        derived[key] += mod;
      }
    }
  }

  // Apply unlocked Skill Tree passive bonuses (derivedBonuses, hpPctBonus, mpPctBonus)
  let hpPctBonus = 0;
  let mpPctBonus = 0;
  if (entity.skillTree) {
    for (const path of entity.skillTree.paths) {
      for (const node of path.nodes) {
        if (!node.unlocked || node.kind !== 'passive' || !node.passiveEffect) continue;
        const pe = node.passiveEffect;
        if (pe.derivedBonuses) {
          for (const [key, mod] of Object.entries(pe.derivedBonuses)) {
            if (key in derived) derived[key] += mod;
          }
        }
        if (pe.hpPctBonus) hpPctBonus += pe.hpPctBonus;
        if (pe.mpPctBonus) mpPctBonus += pe.mpPctBonus;
      }
    }
  }
  if (hpPctBonus > 0 && 'max_hp' in derived) {
    derived.max_hp = Math.round(derived.max_hp * (1 + hpPctBonus));
  }
  if (mpPctBonus > 0 && 'max_mp' in derived) {
    derived.max_mp = Math.round(derived.max_mp * (1 + mpPctBonus));
  }

  // Clamp min/max rules after modifiers
  for (const statDef of ruleset.derivedStats) {
    if (statDef.min !== undefined) derived[statDef.key] = Math.max(statDef.min, derived[statDef.key]);
    if (statDef.max !== undefined) derived[statDef.key] = Math.min(statDef.max, derived[statDef.key]);
  }

  const maxHp = Math.max(1, derived.max_hp ?? 1);
  const maxMp = Math.max(0, derived.max_mp ?? 0);

  const hp = options.fillPools ? maxHp : Math.min(Math.max(0, entity.pools?.hp ?? maxHp), maxHp);
  const mp = options.fillPools ? maxMp : Math.min(Math.max(0, entity.pools?.mp ?? maxMp), maxMp);

  return {
    ...entity,
    derived,
    pools: { hp, mp },
  };
}

export function getXpToNextLevel(level: number, ruleset: Ruleset): number {
  return ruleset.xpCurve.base + (level - 1) * ruleset.xpCurve.growthPerLevel;
}

export function getSkillPointsForLevel(newLevel: number): number {
  return newLevel > 0 && newLevel % 5 === 0 ? 2 : 1;
}

export function computeRoleAutoStatDeltas(
  role: Entity['role'],
  points: number,
  ruleset: Ruleset,
): Record<string, number> {
  const safePoints = Math.max(0, Math.floor(points));
  const deltas: Record<string, number> = {};
  if (safePoints === 0) return deltas;

  const validKeys = new Set(ruleset.attributes.map((a) => a.key));
  const rawOrder =
    role === 'Tank'
      ? ['vit', 'vit', 'str']
      : role === 'Healer' || role === 'Support'
        ? ['wis', 'wis', 'int']
        : ['str', 'dex', 'vit'];
  const order = rawOrder.filter((k) => validKeys.has(k));
  const fallbackKey = ruleset.attributes[0]?.key ?? 'str';

  for (let i = 0; i < safePoints; i++) {
    const key = order.length > 0 ? order[i % order.length] : fallbackKey;
    deltas[key] = (deltas[key] ?? 0) + 1;
  }
  return deltas;
}

export function allocateStatPoints(
  entity: Entity,
  deltas: Record<string, number>,
  ruleset: Ruleset,
  pack: WorldPack,
): { ok: true; entity: Entity; spent: number } | { ok: false; error: string } {
  const available = Math.max(0, Math.floor(entity.unspentStatPoints ?? 0));
  const validKeys = new Set(ruleset.attributes.map((a) => a.key));
  let spent = 0;
  const nextAttrs = { ...entity.baseAttributes };

  for (const [key, rawDelta] of Object.entries(deltas)) {
    const delta = Math.round(rawDelta);
    if (delta === 0) continue;
    if (!validKeys.has(key)) {
      return { ok: false, error: `Unknown attribute "${key}".` };
    }
    if (delta < 0) {
      return { ok: false, error: 'Stat point allocations cannot be negative.' };
    }
    spent += delta;
    nextAttrs[key] = (nextAttrs[key] ?? 10) + delta;
  }

  if (spent === 0) {
    return { ok: false, error: 'No stat points selected.' };
  }
  if (spent > available) {
    return { ok: false, error: `Cannot spend ${spent} points (only ${available} available).` };
  }

  const updated = recalculateEntityDerived(
    {
      ...entity,
      baseAttributes: nextAttrs,
      unspentStatPoints: available - spent,
    },
    ruleset,
    pack,
  );
  return { ok: true, entity: updated, spent };
}

export function grantXp(
  entity: Entity,
  amount: number,
  ruleset: Ruleset,
  pack: WorldPack,
): { entity: Entity; leveledUp: boolean; levelsGained: number; statPointsGained: number; skillPointsGained: number } {
  if (amount <= 0) {
    return { entity, leveledUp: false, levelsGained: 0, statPointsGained: 0, skillPointsGained: 0 };
  }

  let level = entity.level;
  let xp = entity.xp + amount;
  let levelsGained = 0;
  let statPointsGained = 0;
  let skillPointsGained = 0;
  const attrs = { ...entity.baseAttributes };

  while (xp >= getXpToNextLevel(level, ruleset)) {
    xp -= getXpToNextLevel(level, ruleset);
    level += 1;
    levelsGained += 1;
    statPointsGained += 3;
    skillPointsGained += getSkillPointsForLevel(level);
  }

  const isAutoCompanion = !entity.isPlayer && (entity.buildMode ?? 'auto') === 'auto';
  let remainingStatPoints = (entity.unspentStatPoints ?? 0) + statPointsGained;
  const remainingSkillPoints = (entity.unspentSkillPoints ?? 0) + skillPointsGained;

  if (levelsGained > 0 && isAutoCompanion && remainingStatPoints > 0) {
    const autoDeltas = computeRoleAutoStatDeltas(entity.role, remainingStatPoints, ruleset);
    for (const [k, d] of Object.entries(autoDeltas)) {
      attrs[k] = (attrs[k] ?? 10) + d;
    }
    remainingStatPoints = 0;
  }

  let updated: Entity = {
    ...entity,
    level,
    xp,
    baseAttributes: attrs,
    unspentStatPoints: remainingStatPoints,
    unspentSkillPoints: remainingSkillPoints,
    maxActiveSkillSlots: level >= 8 ? 6 : entity.maxActiveSkillSlots,
  };

  if (levelsGained > 0) {
    const canFillPools = !updated.dead && !updated.downed;
    updated = recalculateEntityDerived(updated, ruleset, pack, { fillPools: canFillPools });
    if (updated.dead || updated.downed) {
      updated.pools = { ...updated.pools, hp: 0 };
    }
  }

  return { entity: updated, leveledUp: levelsGained > 0, levelsGained, statPointsGained, skillPointsGained };
}

export function getAttackRollBonusFromStatuses(entity: Entity, ruleset: Ruleset): number {
  let bonus = 0;
  for (const status of entity.statuses) {
    const def = getStatusDef(ruleset, status.key);
    if (def?.attackRollBonus) bonus += def.attackRollBonus;
  }
  return bonus;
}

export function getDamageTakenMultiplier(entity: Entity, ruleset: Ruleset): number {
  let mult = 1;
  for (const status of entity.statuses) {
    const def = getStatusDef(ruleset, status.key);
    if (def?.damageTakenMult) mult *= def.damageTakenMult;
  }
  return mult;
}
