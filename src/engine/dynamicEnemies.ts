import {
  CombatVisualElement,
  DynamicEnemySpec,
  EnemyArchetype,
  EnemyThreatTier,
  Entity,
  GameStateSnapshot,
  Role,
  SkillDef,
  WorldPack,
} from '../types/game';
import { Ruleset } from '../types/ruleset';
import { recalculateEntityDerived } from './stats';
import { findWorldNode } from './worldNodes';

interface ThreatScaling {
  hpMult: number;
  statMod: number;
  xpMult: number;
  goldMult: number;
  maxCount: number;
  primaryExtra: number;
  levelOffset: number;
}

const THREAT_SCALING: Record<EnemyThreatTier, ThreatScaling> = {
  minion: { hpMult: 0.55, statMod: -2, xpMult: 0.6, goldMult: 0.5, maxCount: 4, primaryExtra: 0, levelOffset: -1 },
  standard: { hpMult: 0.85, statMod: -1, xpMult: 1.0, goldMult: 1.0, maxCount: 4, primaryExtra: 0, levelOffset: 0 },
  elite: { hpMult: 1.35, statMod: 2, xpMult: 1.6, goldMult: 1.6, maxCount: 2, primaryExtra: 0, levelOffset: 2 },
  rare: { hpMult: 1.35, statMod: 2, xpMult: 2.4, goldMult: 2.5, maxCount: 1, primaryExtra: 3, levelOffset: 2 },
  boss: { hpMult: 2.2, statMod: 3, xpMult: 3.0, goldMult: 3.0, maxCount: 1, primaryExtra: 1, levelOffset: 3 },
  overwhelming: { hpMult: 2.8, statMod: 5, xpMult: 5.0, goldMult: 4.5, maxCount: 1, primaryExtra: 2, levelOffset: 6 },
};

const ARCHETYPE_DEFAULTS: Record<
  EnemyArchetype,
  {
    role: Role;
    band: 'Melee' | 'Close' | 'Far';
    attrs: Record<string, number>;
    primaryKey: string;
    accentColor: string;
    defaultElement: CombatVisualElement;
  }
> = {
  bruiser: {
    role: 'Mob',
    band: 'Melee',
    attrs: { str: 12, dex: 9, int: 6, vit: 11, wis: 7 },
    primaryKey: 'str',
    accentColor: '#f87171',
    defaultElement: 'physical',
  },
  beast: {
    role: 'Mob',
    band: 'Melee',
    attrs: { str: 12, dex: 12, int: 4, vit: 11, wis: 8 },
    primaryKey: 'str',
    accentColor: '#fb923c',
    defaultElement: 'bleed',
  },
  skirmisher: {
    role: 'DPS',
    band: 'Close',
    attrs: { str: 10, dex: 13, int: 7, vit: 9, wis: 8 },
    primaryKey: 'dex',
    accentColor: '#f472b6',
    defaultElement: 'bleed',
  },
  caster: {
    role: 'DPS',
    band: 'Far',
    attrs: { str: 6, dex: 10, int: 13, vit: 8, wis: 12 },
    primaryKey: 'int',
    accentColor: '#a78bfa',
    defaultElement: 'void',
  },
  tank: {
    role: 'Tank',
    band: 'Melee',
    attrs: { str: 11, dex: 7, int: 6, vit: 14, wis: 9 },
    primaryKey: 'vit',
    accentColor: '#60a5fa',
    defaultElement: 'shield',
  },
  support: {
    role: 'Healer',
    band: 'Far',
    attrs: { str: 6, dex: 9, int: 11, vit: 9, wis: 13 },
    primaryKey: 'wis',
    accentColor: '#34d399',
    defaultElement: 'heal',
  },
};

function slugifyId(name: string): string {
  const clean = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return clean || 'foe';
}

export function getPartyAverageLevel(state: GameStateSnapshot): number {
  const levels = state.partyIds
    .map((id) => state.entities[id]?.level)
    .filter((lvl): lvl is number => typeof lvl === 'number' && lvl > 0);
  if (levels.length === 0) return 1;
  return Math.max(1, Math.round(levels.reduce((a, b) => a + b, 0) / levels.length));
}

export function computeEnemyLevel(threat: EnemyThreatTier, partyAvgLevel: number, levelHint?: number): number {
  if (threat === 'overwhelming') {
    const minLv = Math.max(partyAvgLevel + 4, 7);
    const maxLv = Math.max(partyAvgLevel + 12, 20);
    if (typeof levelHint === 'number' && Number.isFinite(levelHint)) {
      return Math.max(minLv, Math.min(maxLv, Math.round(levelHint)));
    }
    return Math.max(partyAvgLevel + 6, 8);
  }
  const base = Math.max(1, partyAvgLevel + THREAT_SCALING[threat].levelOffset);
  if (typeof levelHint === 'number' && Number.isFinite(levelHint)) {
    const minLv = Math.max(1, base - 2);
    const maxLv = base + 2;
    return Math.max(minLv, Math.min(maxLv, Math.round(levelHint)));
  }
  return base;
}

export function synthesizeUnknownMobSpec(mobId: string): DynamicEnemySpec {
  const cleaned = mobId
    .replace(/^mob_/i, '')
    .replace(/[_-]+/g, ' ')
    .trim();
  const title = cleaned
    ? cleaned.replace(/\b\w/g, (ch) => ch.toUpperCase())
    : 'Hostile Challenger';
  return {
    name: title,
    count: 1,
    archetype: 'bruiser',
    threat: 'standard',
    blurb: `A ${title.toLowerCase()} entering the fray.`,
  };
}

function buildArchetypeSkills(
  enemySlug: string,
  archetype: EnemyArchetype,
  threat: EnemyThreatTier,
  element: CombatVisualElement,
  signatureMove?: string,
): { skillIds: string[]; battleSkills: Record<string, SkillDef> } {
  const battleSkills: Record<string, SkillDef> = {};
  const skillIds: string[] = [];

  const addSkill = (def: SkillDef) => {
    battleSkills[def.id] = def;
    skillIds.push(def.id);
  };

  if (archetype === 'bruiser' || archetype === 'beast') {
    addSkill({
      id: `es_${enemySlug}_smash`,
      name: archetype === 'beast' ? 'Rending Claws' : 'Heavy Strike',
      description: 'A crushing melee blow.',
      mpCost: 4,
      cooldown: 2,
      range: 'Melee',
      targetType: 'single_enemy',
      powerStat: 'atk',
      damageMult: 1.25,
      damageDice: '1d6',
      applyStatus: archetype === 'beast' ? { key: 'bleeding', duration: 2, target: 'target', chance: 0.65 } : undefined,
      tag: 'attack',
      element: archetype === 'beast' ? 'bleed' : element,
    });
  } else if (archetype === 'skirmisher') {
    addSkill({
      id: `es_${enemySlug}_mark`,
      name: 'Exploit Opening',
      description: 'Marks a target to take increased damage.',
      mpCost: 5,
      cooldown: 2,
      range: 'Close',
      targetType: 'single_enemy',
      powerStat: 'atk',
      damageMult: 1.15,
      damageDice: '1d6',
      applyStatus: { key: 'marked', duration: 2, target: 'target', chance: 0.85 },
      tag: 'debuff',
      element: element === 'physical' ? 'bleed' : element,
    });
    if (threat === 'elite' || threat === 'rare' || threat === 'boss' || threat === 'overwhelming') {
      addSkill({
        id: `es_${enemySlug}_flurry`,
        name: 'Vicious Cut',
        description: 'Inflicts a deep bleeding wound.',
        mpCost: 6,
        cooldown: 2,
        range: 'Close',
        targetType: 'single_enemy',
        powerStat: 'atk',
        damageMult: 1.3,
        damageDice: '1d6',
        applyStatus: { key: 'bleeding', duration: 3, target: 'target', chance: 0.8 },
        tag: 'attack',
        element: 'bleed',
      });
    }
  } else if (archetype === 'caster') {
    addSkill({
      id: `es_${enemySlug}_bolt`,
      name: element === 'fire' ? 'Cinder Bolt' : element === 'ice' ? 'Frost Lance' : element === 'lightning' ? 'Arc Bolt' : element === 'cyber' ? 'EMP Spike' : 'Hex Bolt',
      description: 'A focused ranged spell.',
      mpCost: 5,
      cooldown: 1,
      range: 'Far',
      targetType: 'single_enemy',
      powerStat: 'mag',
      damageMult: 1.25,
      damageDice: '1d6',
      applyStatus: element === 'fire' ? { key: 'burning', duration: 2, target: 'target', chance: 0.65 } : undefined,
      tag: 'attack',
      element,
    });
    addSkill({
      id: `es_${enemySlug}_silence`,
      name: element === 'cyber' ? 'Signal Jam' : 'Hush Sigil',
      description: 'Disrupts spellcasting for 2 turns.',
      mpCost: 7,
      cooldown: 3,
      range: 'Far',
      targetType: 'single_enemy',
      powerStat: 'mag',
      damageMult: 0.85,
      damageDice: '1d4',
      applyStatus: { key: 'silenced', duration: 2, target: 'target', chance: 0.7 },
      tag: 'debuff',
      element: element === 'cyber' ? 'cyber' : 'void',
    });
  } else if (archetype === 'tank') {
    addSkill({
      id: `es_${enemySlug}_bulwark`,
      name: 'Iron Bulwark',
      description: 'Raises a defensive barrier.',
      mpCost: 5,
      cooldown: 3,
      range: 'Self',
      targetType: 'self',
      powerStat: 'none',
      applyStatus: { key: 'shielded', duration: 2, target: 'self' },
      tag: 'buff',
      element: 'shield',
    });
    addSkill({
      id: `es_${enemySlug}_slam`,
      name: 'Shield Slam',
      description: 'Disrupts an opponent with a heavy shove.',
      mpCost: 5,
      cooldown: 2,
      range: 'Melee',
      targetType: 'single_enemy',
      powerStat: 'atk',
      damageMult: 1.0,
      damageDice: '1d6',
      applyStatus: { key: 'weakened', duration: 2, target: 'target', chance: 0.75 },
      tag: 'debuff',
      element: 'physical',
    });
  } else if (archetype === 'support') {
    addSkill({
      id: `es_${enemySlug}_mend`,
      name: 'Field Mend',
      description: 'Restores health to an ally.',
      mpCost: 6,
      cooldown: 2,
      range: 'AnyAlly',
      targetType: 'single_ally',
      powerStat: 'mag',
      healBase: 10,
      healMult: 0.7,
      healDice: '1d6',
      cleanseStatuses: ['poisoned', 'bleeding', 'burning'],
      tag: 'heal',
      element: 'heal',
    });
    addSkill({
      id: `es_${enemySlug}_empower`,
      name: 'War Hymn',
      description: 'Empowers an ally for 2 turns.',
      mpCost: 6,
      cooldown: 3,
      range: 'AnyAlly',
      targetType: 'single_ally',
      powerStat: 'none',
      applyStatus: { key: 'empowered', duration: 2, target: 'target' },
      tag: 'buff',
      element: 'buff',
    });
  }

  // Extra tactical skill for elite+
  if ((threat === 'elite' || threat === 'rare') && skillIds.length < 2) {
    addSkill({
      id: `es_${enemySlug}_rally`,
      name: 'Battle Focus',
      description: 'Empowers strikes for 2 turns.',
      mpCost: 6,
      cooldown: 3,
      range: 'Self',
      targetType: 'self',
      powerStat: 'none',
      applyStatus: { key: 'empowered', duration: 2, target: 'self' },
      tag: 'buff',
      element: 'buff',
    });
  }

  // Signature / Boss Ultimate move
  if (signatureMove || threat === 'boss' || threat === 'overwhelming') {
    const isBoss = threat === 'boss' || threat === 'overwhelming';
    addSkill({
      id: `es_${enemySlug}_sig`,
      name: signatureMove?.trim() || (isBoss ? 'Sovereign Surge' : 'Signature Blow'),
      description: isBoss
        ? 'A devastating telegraphed ultimate hitting the entire party.'
        : 'A signature tactical strike.',
      mpCost: isBoss ? 10 : 7,
      cooldown: isBoss ? 3 : 2,
      range: archetype === 'bruiser' || archetype === 'tank' || archetype === 'beast' ? 'Close' : 'Far',
      targetType: isBoss ? 'all_enemies' : 'single_enemy',
      powerStat: archetype === 'caster' || archetype === 'support' ? 'mag' : 'atk',
      damageMult: isBoss ? 1.55 : 1.4,
      damageDice: isBoss ? '2d6' : '1d8',
      applyStatus:
        isBoss
          ? {
              key: element === 'fire' ? 'burning' : element === 'bleed' ? 'bleeding' : 'marked',
              duration: 2,
              target: 'target',
              chance: 0.75,
            }
          : undefined,
      tag: 'attack',
      element,
    });
  }

  return { skillIds, battleSkills };
}

function findPromotedSource(
  spec: DynamicEnemySpec,
  state: GameStateSnapshot,
  pack: WorldPack,
): { kind: 'entity'; entity: Entity } | { kind: 'ambient'; name: string; blurb: string; id: string } | null {
  const normName = spec.name.trim().toLowerCase();

  if (spec.entityId && state.entities[spec.entityId] && !state.entities[spec.entityId].isPlayer) {
    return { kind: 'entity', entity: state.entities[spec.entityId] };
  }
  const byNameEnt = Object.values(state.entities).find(
    (e) => !e.isPlayer && e.name.trim().toLowerCase() === normName,
  );
  if (byNameEnt) {
    return { kind: 'entity', entity: byNameEnt };
  }

  const node = findWorldNode(pack, state, state.currentNodeId);
  if (node) {
    if (spec.entityId) {
      const amb = node.ambientNpcs.find((a) => a.id === spec.entityId);
      if (amb) return { kind: 'ambient', ...amb };
    }
    const ambByName = node.ambientNpcs.find((a) => a.name.trim().toLowerCase() === normName);
    if (ambByName) return { kind: 'ambient', ...ambByName };
  }

  return null;
}

export function buildDynamicEnemies(
  specs: DynamicEnemySpec[],
  state: GameStateSnapshot,
  ruleset: Ruleset,
  pack: WorldPack,
  existingEnemies: Record<string, Entity> = {},
): { enemies: Record<string, Entity>; battleSkills: Record<string, SkillDef> } {
  const partyAvg = getPartyAverageLevel(state);
  const livingPartyCount = Math.max(1, state.partyIds.filter((id) => state.entities[id] && !state.entities[id].dead).length);
  const enemies: Record<string, Entity> = {};
  const battleSkills: Record<string, SkillDef> = {};
  const slugCounts: Record<string, number> = {};

  for (const existingId of Object.keys(existingEnemies)) {
    const [prefix] = existingId.split('#');
    slugCounts[prefix] = (slugCounts[prefix] ?? 0) + 1;
  }

  for (const spec of specs) {
    const threat: EnemyThreatTier = spec.threat ?? 'standard';
    const scale = THREAT_SCALING[threat];
    const archetype: EnemyArchetype = spec.archetype ?? 'bruiser';
    const archDef = ARCHETYPE_DEFAULTS[archetype];
    const maxAllowed = scale.maxCount;
    const count = Math.max(1, Math.min(maxAllowed, Math.round(spec.count ?? 1)));

    const promoted = findPromotedSource(spec, state, pack);
    const resolvedName = promoted?.kind === 'entity' ? promoted.entity.name : promoted?.kind === 'ambient' ? promoted.name : spec.name.trim();
    const resolvedBlurb =
      spec.blurb?.trim() ||
      (promoted?.kind === 'entity' ? promoted.entity.blurb : promoted?.kind === 'ambient' ? promoted.blurb : `A ${threat} ${archetype}.`);
    const element: CombatVisualElement = spec.element ?? archDef.defaultElement;
    const baseSlug = `dyn_${slugifyId(promoted?.kind === 'entity' ? promoted.entity.id : resolvedName)}`;

    const { skillIds, battleSkills: genSkills } = buildArchetypeSkills(
      baseSlug,
      archetype,
      threat,
      element,
      spec.signatureMove,
    );
    Object.assign(battleSkills, genSkills);

    for (let i = 0; i < count; i++) {
      const idx = slugCounts[baseSlug] ?? 0;
      slugCounts[baseSlug] = idx + 1;
      const id = `${baseSlug}#${idx + 1}`;
      const suffix = count > 1 || idx > 0 ? ` ${idx + 1}` : '';

      const baseLevel =
        promoted?.kind === 'entity'
          ? Math.max(promoted.entity.level, computeEnemyLevel(threat, partyAvg, spec.levelHint))
          : computeEnemyLevel(threat, partyAvg, spec.levelHint);

      const baseAttrs: Record<string, number> = {};
      if (promoted?.kind === 'entity') {
        // Known entity promotion keeps its own stats instead of scaling down
        for (const attr of ruleset.attributes) {
          const ownVal = promoted.entity.baseAttributes[attr.key] ?? archDef.attrs[attr.key] ?? attr.defaultValue;
          baseAttrs[attr.key] = Math.max(4, ownVal + Math.max(0, scale.statMod));
        }
      } else {
        const levelGrowth = Math.max(0, baseLevel - 1) * 0.5;
        for (const attr of ruleset.attributes) {
          const baseVal = archDef.attrs[attr.key] ?? attr.defaultValue;
          const primaryBoost = attr.key === archDef.primaryKey ? scale.primaryExtra : 0;
          baseAttrs[attr.key] = Math.max(3, Math.round(baseVal + levelGrowth + scale.statMod + primaryBoost));
        }
      }

      const portraitOverride =
        (promoted && state.portraitOverrides?.[promoted.kind === 'entity' ? promoted.entity.id : promoted.id]) ||
        state.portraitOverrides?.[baseSlug];
      const portraitId =
        portraitOverride?.portraitId ??
        (promoted?.kind === 'entity' ? promoted.entity.portraitId : undefined);
      const portraitFit =
        portraitOverride?.fit ??
        (promoted?.kind === 'entity' ? promoted.entity.portraitFit : 'cover');

      const baseXp = 28 + baseLevel * 12;
      const baseGold = 12 + baseLevel * 7;

      const entityRaw: Entity = {
        id,
        name: `${resolvedName}${suffix}`,
        tier: 0,
        role: archDef.role,
        isEnemy: true,
        blurb: resolvedBlurb,
        monogram: resolvedName.slice(0, 1).toUpperCase() || '?',
        accentColor:
          spec.accentColor ||
          (promoted?.kind === 'entity' ? promoted.entity.accentColor : undefined) ||
          archDef.accentColor,
        portraitId,
        portraitFit,
        level: baseLevel,
        xp: 0,
        baseAttributes: baseAttrs,
        pools: { hp: 1, mp: 0 },
        derived: {},
        equipment: Object.fromEntries(ruleset.equipmentSlots.map((slot) => [slot.key, null])),
        skillIds,
        cooldowns: {},
        statuses: [],
        gambits: [],
        defaultBand: spec.band ?? archDef.band,
        downed: false,
        dead: false,
        deathSaves: { successes: 0, failures: 0 },
        xpReward: Math.max(10, Math.round(baseXp * scale.xpMult)),
        goldReward: Math.max(5, Math.round(baseGold * scale.goldMult)),
        templateId:
          promoted?.kind === 'entity'
            ? promoted.entity.id
            : promoted?.kind === 'ambient'
              ? promoted.id
              : spec.entityId?.trim() || baseSlug,
        archetype,
        threatTier: threat,
        signatureMove: spec.signatureMove?.trim(),
        element,
      };

      const computed = recalculateEntityDerived(entityRaw, ruleset, pack, { fillPools: true });
      const partySizeHpMult =
        threat === 'boss' || threat === 'overwhelming'
          ? 1
          : livingPartyCount === 1
            ? 0.78
            : livingPartyCount === 2
              ? 0.9
              : 1;
      const scaledMaxHp = Math.max(12, Math.round((computed.derived.max_hp ?? 40) * scale.hpMult * partySizeHpMult));
      const scaledMaxMp = Math.max(15, (computed.derived.max_mp ?? 20) + (threat === 'boss' || threat === 'overwhelming' ? 25 : 0));

      enemies[id] = {
        ...computed,
        derived: {
          ...computed.derived,
          max_hp: scaledMaxHp,
          max_mp: scaledMaxMp,
        },
        pools: {
          hp: scaledMaxHp,
          mp: scaledMaxMp,
        },
      };
    }
  }

  return { enemies, battleSkills };
}
