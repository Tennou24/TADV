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

export function grantXp(
  entity: Entity,
  amount: number,
  ruleset: Ruleset,
  pack: WorldPack,
): { entity: Entity; leveledUp: boolean; levelsGained: number } {
  if (amount <= 0) return { entity, leveledUp: false, levelsGained: 0 };

  let level = entity.level;
  let xp = entity.xp + amount;
  let levelsGained = 0;
  const attrs = { ...entity.baseAttributes };

  while (xp >= getXpToNextLevel(level, ruleset)) {
    xp -= getXpToNextLevel(level, ruleset);
    level += 1;
    levelsGained += 1;
    // Role-biased deterministic growth so leveling feels rewarding right away
    attrs.vit = (attrs.vit ?? 10) + 1;
    if (entity.role === 'Tank') {
      attrs.vit += 1;
      attrs.str = (attrs.str ?? 10) + 1;
    } else if (entity.role === 'Healer') {
      attrs.wis = (attrs.wis ?? 10) + 2;
      attrs.int = (attrs.int ?? 10) + 1;
    } else {
      attrs.str = (attrs.str ?? 10) + 1;
      attrs.dex = (attrs.dex ?? 10) + 1;
    }
  }

  let updated: Entity = {
    ...entity,
    level,
    xp,
    baseAttributes: attrs,
  };

  if (levelsGained > 0) {
    updated = recalculateEntityDerived(updated, ruleset, pack, { fillPools: true });
    updated.downed = false;
    updated.dead = false;
    updated.statuses = updated.statuses.filter((s) => s.key !== 'downed');
  }

  return { entity: updated, leveledUp: levelsGained > 0, levelsGained };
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
