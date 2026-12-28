import { jsonrepair } from 'jsonrepair';
import { z } from 'zod';
import {
  CharacterSkillTree,
  CombatVisualElement,
  Entity,
  PassiveEffectDef,
  Role,
  SkillDef,
  SkillTreeNode,
  SkillTreePath,
  WorldConfig,
  WorldPack,
} from '../types/game';
import { Ruleset } from '../types/ruleset';
import { recalculateEntityDerived } from './stats';

export const DEFAULT_MAX_ACTIVE_SKILL_SLOTS = 5;
export const EXPANDED_MAX_ACTIVE_SKILL_SLOTS = 6;

export function getMaxActiveSkillSlots(level: number): number {
  return level >= 8 ? EXPANDED_MAX_ACTIVE_SKILL_SLOTS : DEFAULT_MAX_ACTIVE_SKILL_SLOTS;
}

interface PathTemplate {
  name: string;
  archetypeTag: string;
  themeColor: string;
  tagline: string;
  primaryStat: 'atk' | 'mag' | 'def';
  element: CombatVisualElement;
  range: 'Melee' | 'Close' | 'Far' | 'Self' | 'AnyAlly';
  statusKey: string;
  isHealPath?: boolean;
  isTankPath?: boolean;
  names: string[]; // length 10
}

function getRolePathTemplates(role: Role): [PathTemplate, PathTemplate, PathTemplate] {
  if (role === 'Tank') {
    return [
      {
        name: 'Bulwark',
        archetypeTag: 'Protection',
        themeColor: '#60a5fa',
        tagline: 'Hold the line, mitigate damage, and protect allies.',
        primaryStat: 'def',
        element: 'shield',
        range: 'Melee',
        statusKey: 'shielded',
        isTankPath: true,
        names: [
          'Brace Strike',
          'Iron Conditioning',
          'Aegis Stance',
          'Stalwart Reserves',
          'Shockwave Guard',
          'Vigilant Counter',
          'Bastion Provoke',
          'Unbroken Shell',
          'Fortress Will',
          'Citadel Slam',
        ],
      },
      {
        name: 'Vanguard',
        archetypeTag: 'Bruiser',
        themeColor: '#f59e0b',
        tagline: 'Lead the charge with heavy armor-breaking blows.',
        primaryStat: 'atk',
        element: 'physical',
        range: 'Melee',
        statusKey: 'weakened',
        names: [
          'Shield Smash',
          'Heavy Frame',
          'Crushing Blow',
          'Tireless March',
          'Cleave Sweep',
          'Exploit Weakness',
          'Concussive Charge',
          'Focused Edge',
          'Warlord Tempo',
          'Titan Breaker',
        ],
      },
      {
        name: 'Warden',
        archetypeTag: 'Control',
        themeColor: '#34d399',
        tagline: 'Lock down threats and sustain through attrition.',
        primaryStat: 'def',
        element: 'radiant',
        range: 'Close',
        statusKey: 'taunted',
        isTankPath: true,
        names: [
          'Warden Pulse',
          'Steadfast Vitality',
          'Rally Call',
          'Focused Recovery',
          'Sanctuary Ring',
          'Mending Grit',
          'Binding Shout',
          'Guardian Aegis',
          'Enduring Oath',
          'Judgment Halo',
        ],
      },
    ];
  }

  if (role === 'Healer' || role === 'Support') {
    return [
      {
        name: 'Restoration',
        archetypeTag: 'Healing',
        themeColor: '#34d399',
        tagline: 'Direct healing, cleansing, and downed-ally recovery.',
        primaryStat: 'mag',
        element: 'heal',
        range: 'AnyAlly',
        statusKey: 'regen',
        isHealPath: true,
        names: [
          'Field Mend',
          'Triage Training',
          'Vital Renewal',
          'Deep Focus',
          'Wave of Grace',
          'Radiant Care',
          'Reviving Prayer',
          'Warded Spirit',
          'Swift Relief',
          'Sanctuary Bloom',
        ],
      },
      {
        name: 'Tactician',
        archetypeTag: 'Buff & Synergy',
        themeColor: '#fbbf24',
        tagline: 'Amplify party damage, defenses, and tempo.',
        primaryStat: 'mag',
        element: 'buff',
        range: 'AnyAlly',
        statusKey: 'empowered',
        names: [
          'Guiding Spark',
          'Sharp Insight',
          'Battle Hymn',
          'Steady Breath',
          'Aegis Chorus',
          'Marked Synergy',
          'Tactical Surge',
          'Keen Precision',
          'Tempo Mastery',
          'Ascendant Command',
        ],
      },
      {
        name: 'Judgment',
        archetypeTag: 'Ranged Control',
        themeColor: '#a78bfa',
        tagline: 'Long-range pressure, debuffs, and spell disruption.',
        primaryStat: 'mag',
        element: 'radiant',
        range: 'Far',
        statusKey: 'marked',
        names: [
          'Lumen Dart',
          'Arcane Discipline',
          'Censure Mark',
          'Channel Flow',
          'Prism Arc',
          'Siphon Light',
          'Silence Seal',
          'Starlight Edge',
          'Astral Cadence',
          'Solar Judgment',
        ],
      },
    ];
  }

  // Default DPS / Specialist
  return [
    {
      name: 'Precision',
      archetypeTag: 'Striker',
      themeColor: '#f87171',
      tagline: 'High single-target damage, crits, and bleed pressure.',
      primaryStat: 'atk',
      element: 'bleed',
      range: 'Melee',
      statusKey: 'bleeding',
      names: [
        'Quick Slash',
        'Honed Technique',
        'Rending Cut',
        'Combat Poise',
        'Twin Flurry',
        'Expose Flaw',
        'Crippling Thrust',
        'Killer Instinct',
        'Fluid Footwork',
        'Severing Finale',
      ],
    },
    {
      name: 'Skirmish',
      archetypeTag: 'Mobility',
      themeColor: '#38bdf8',
      tagline: 'Flexible ranged bursts, marking, and momentum.',
      primaryStat: 'atk',
      element: 'lightning',
      range: 'Far',
      statusKey: 'marked',
      names: [
        'Snap Shot',
        'Swift Reflexes',
        'Pinning Mark',
        'Steady Flow',
        'Volley Sweep',
        'Opportunist',
        'Shock Bolt',
        'Opening Eye',
        'Rapid Reload',
        'Storm Barrage',
      ],
    },
    {
      name: 'Catalyst',
      archetypeTag: 'Elemental',
      themeColor: '#c084fc',
      tagline: 'Elemental bursts, status effects, and area control.',
      primaryStat: 'mag',
      element: 'fire',
      range: 'Far',
      statusKey: 'burning',
      names: [
        'Ember Lance',
        'Volatile Focus',
        'Ignite Burst',
        'Siphoning Core',
        'Cinder Wave',
        'Blood Drain',
        'Silence Pulse',
        'Arcane Shield',
        'Peak Resonance',
        'Nova Collapse',
      ],
    },
  ];
}

function buildTierSkillDef(
  skillId: string,
  name: string,
  tier: number,
  path: PathTemplate,
): SkillDef {
  if (tier === 1) {
    if (path.isHealPath) {
      return {
        id: skillId,
        name,
        description: 'Restores HP to a single ally.',
        mpCost: 5,
        cooldown: 1,
        range: 'AnyAlly',
        targetType: 'single_ally',
        powerStat: 'mag',
        healBase: 10,
        healMult: 0.75,
        healDice: '1d6',
        canUseOutOfCombat: true,
        tag: 'heal',
        element: 'heal',
      };
    }
    return {
      id: skillId,
      name,
      description: 'Core opening strike.',
      mpCost: 5,
      cooldown: 1,
      range: path.range === 'AnyAlly' ? 'Far' : path.range,
      targetType: 'single_enemy',
      powerStat: path.primaryStat,
      damageMult: 1.25,
      damageDice: '1d6',
      threatMult: path.isTankPath ? 1.5 : 1.0,
      tag: 'attack',
      element: path.element,
    };
  }

  if (tier === 3) {
    if (path.isHealPath) {
      return {
        id: skillId,
        name,
        description: 'Heals an ally and grants Renew (3t).',
        mpCost: 7,
        cooldown: 2,
        range: 'AnyAlly',
        targetType: 'single_ally',
        powerStat: 'mag',
        healBase: 8,
        healMult: 0.5,
        applyStatus: { key: 'regen', duration: 3, target: 'target' },
        cleanseStatuses: ['poisoned', 'bleeding'],
        canUseOutOfCombat: true,
        tag: 'heal',
        element: 'heal',
      };
    }
    if (path.isTankPath) {
      return {
        id: skillId,
        name,
        description: `Raises Shielded stance (2t) and generates threat.`,
        mpCost: 7,
        cooldown: 2,
        range: 'Self',
        targetType: 'self',
        powerStat: 'none',
        threatFlat: 28,
        applyStatus: { key: 'shielded', duration: 2, target: 'self' },
        tag: 'buff',
        element: 'shield',
      };
    }
    if (path.archetypeTag === 'Buff & Synergy') {
      return {
        id: skillId,
        name,
        description: 'Grants Empowered (2t) to an ally.',
        mpCost: 7,
        cooldown: 2,
        range: 'AnyAlly',
        targetType: 'single_ally',
        powerStat: 'none',
        applyStatus: { key: 'empowered', duration: 2, target: 'target' },
        tag: 'buff',
        element: 'buff',
      };
    }
    return {
      id: skillId,
      name,
      description: `Tactical strike applying ${path.statusKey}.`,
      mpCost: 7,
      cooldown: 2,
      range: path.range === 'AnyAlly' ? 'Far' : path.range,
      targetType: 'single_enemy',
      powerStat: path.primaryStat,
      damageMult: 1.35,
      damageDice: '1d8',
      applyStatus: { key: path.statusKey, duration: 2, target: 'target', chance: 0.85 },
      tag: 'debuff',
      element: path.element,
    };
  }

  if (tier === 5) {
    if (path.isHealPath) {
      return {
        id: skillId,
        name,
        description: 'Restores HP across the entire party.',
        mpCost: 10,
        cooldown: 2,
        range: 'AnyAlly',
        targetType: 'all_allies',
        powerStat: 'mag',
        healBase: 14,
        healMult: 0.85,
        healDice: '2d6',
        canUseOutOfCombat: true,
        tag: 'heal',
        element: 'heal',
      };
    }
    if (path.archetypeTag === 'Buff & Synergy') {
      return {
        id: skillId,
        name,
        description: 'Shields every party member for 2 turns.',
        mpCost: 10,
        cooldown: 2,
        range: 'AnyAlly',
        targetType: 'all_allies',
        powerStat: 'none',
        applyStatus: { key: 'shielded', duration: 2, target: 'target' },
        tag: 'buff',
        element: 'shield',
      };
    }
    return {
      id: skillId,
      name,
      description: 'Mid-tier signature wave hitting all enemies.',
      mpCost: 10,
      cooldown: 2,
      range: path.range === 'Melee' ? 'Close' : 'Far',
      targetType: 'all_enemies',
      powerStat: path.primaryStat,
      damageMult: 1.65,
      damageDice: '2d6',
      threatMult: path.isTankPath ? 1.8 : 1.0,
      tag: 'attack',
      element: path.element,
    };
  }

  if (tier === 7) {
    if (path.isHealPath) {
      return {
        id: skillId,
        name,
        description: 'Revives a downed ally with heavy healing and cleanses debuffs.',
        mpCost: 13,
        cooldown: 3,
        range: 'AnyAlly',
        targetType: 'single_ally',
        powerStat: 'mag',
        healBase: 28,
        healMult: 1.1,
        healDice: '2d8',
        revivesDowned: true,
        cleanseStatuses: ['poisoned', 'bleeding', 'burning', 'weakened', 'silenced'],
        canUseOutOfCombat: true,
        tag: 'heal',
        element: 'radiant',
      };
    }
    return {
      id: skillId,
      name,
      description: `High-impact strike inflicting ${path.element === 'fire' || path.element === 'void' || path.element === 'lightning' ? 'Silenced' : 'Stunned'}.`,
      mpCost: 13,
      cooldown: 3,
      range: path.range === 'AnyAlly' ? 'Far' : path.range,
      targetType: 'single_enemy',
      powerStat: path.primaryStat,
      damageMult: 1.85,
      damageDice: '2d8',
      applyStatus: {
        key: path.element === 'fire' || path.element === 'void' || path.element === 'lightning' ? 'silenced' : 'stunned',
        duration: 1,
        target: 'target',
        chance: 0.85,
      },
      tag: 'debuff',
      element: path.element,
    };
  }

  // Tier 10 Capstone (2 SP)
  if (path.isHealPath) {
    return {
      id: skillId,
      name,
      description: 'Capstone: Full-party burst heal, cleanse, and Empowered (2t).',
      mpCost: 18,
      cooldown: 4,
      range: 'AnyAlly',
      targetType: 'all_allies',
      powerStat: 'mag',
      healBase: 32,
      healMult: 1.4,
      healDice: '3d8',
      revivesDowned: true,
      applyStatus: { key: 'empowered', duration: 2, target: 'target' },
      cleanseStatuses: ['poisoned', 'bleeding', 'burning', 'weakened', 'silenced', 'marked'],
      tag: 'heal',
      element: 'radiant',
    };
  }
  return {
    id: skillId,
    name,
    description: `Capstone ultimate striking all enemies with ${path.statusKey}.`,
    mpCost: 18,
    cooldown: 4,
    range: path.range === 'Melee' ? 'Close' : 'Far',
    targetType: 'all_enemies',
    powerStat: path.primaryStat,
    damageMult: 2.4,
    damageDice: '3d8',
    applyStatus: { key: path.statusKey, duration: 2, target: 'target', chance: 0.9 },
    tag: 'attack',
    element: path.element,
  };
}

function buildTierPassiveEffect(tier: number, pathIndex: 0 | 1 | 2, path: PathTemplate): { desc: string; effect: PassiveEffectDef } {
  if (tier === 2) {
    const stat = path.primaryStat === 'mag' ? 'mag' : path.primaryStat === 'def' ? 'def' : 'atk';
    return {
      desc: `+3 ${stat.toUpperCase()}, +15 Max HP.`,
      effect: { derivedBonuses: { [stat]: 3, max_hp: 15 } },
    };
  }
  if (tier === 4) {
    if (pathIndex % 2 === 0) {
      return {
        desc: '+2 MP regen per combat turn.',
        effect: { mpRegenBonus: 2 },
      };
    }
    return {
      desc: '+10% Max HP and +10% Max MP.',
      effect: { hpPctBonus: 0.1, mpPctBonus: 0.1 },
    };
  }
  if (tier === 6) {
    if (path.isHealPath) {
      return {
        desc: '+20% healing output.',
        effect: { healBonusPct: 0.2 },
      };
    }
    if (path.element === 'bleed' || path.element === 'fire' || path.element === 'void') {
      return {
        desc: '12% lifesteal on attack damage.',
        effect: { lifestealPct: 0.12 },
      };
    }
    return {
      desc: '+20% damage against marked or debuffed enemies.',
      effect: { markedDamageBonusPct: 0.2 },
    };
  }
  if (tier === 8) {
    if (path.isTankPath || path.isHealPath) {
      return {
        desc: 'Start every combat with Shielded (2t).',
        effect: { startCombatStatus: { key: 'shielded', duration: 2 } },
      };
    }
    return {
      desc: 'Critical hit range widened by +1 (crit_threshold -1).',
      effect: { derivedBonuses: { crit_threshold: -1 } },
    };
  }
  // Tier 9 Grandmaster
  if (pathIndex === 0) {
    return {
      desc: 'All skill cooldowns reduced by 1 turn (min 1).',
      effect: { cooldownReduction: 1 },
    };
  }
  const stat = path.primaryStat === 'mag' ? 'mag' : path.primaryStat === 'def' ? 'def' : 'atk';
  return {
    desc: `+6 ${stat.toUpperCase()} and +15% Max HP.`,
    effect: { derivedBonuses: { [stat]: 6 }, hpPctBonus: 0.15 },
  };
}

export function generateDeterministicSkillTree(entity: Pick<Entity, 'id' | 'name' | 'role' | 'className' | 'blurb'>): CharacterSkillTree {
  const templates = getRolePathTemplates(entity.role);
  const paths = templates.map((tpl, pathIdxRaw) => {
    const pathIndex = pathIdxRaw as 0 | 1 | 2;
    const nodes: SkillTreeNode[] = [];
    for (let tier = 1; tier <= 10; tier++) {
      const isActive = tier === 1 || tier === 3 || tier === 5 || tier === 7 || tier === 10;
      const nodeId = `st_${entity.id}_p${pathIndex}_t${tier}`;
      const name = tpl.names[tier - 1] ?? `${tpl.name} Tier ${tier}`;
      const spCost = tier === 10 ? 2 : 1;
      const unlocked = pathIndex === 0 && tier === 1;

      if (isActive) {
        const skillDef = buildTierSkillDef(nodeId, name, tier, tpl);
        nodes.push({
          id: nodeId,
          pathIndex,
          tier,
          kind: 'active',
          name,
          description: skillDef.description,
          spCost,
          unlocked,
          skillDef,
        });
      } else {
        const p = buildTierPassiveEffect(tier, pathIndex, tpl);
        nodes.push({
          id: nodeId,
          pathIndex,
          tier,
          kind: 'passive',
          name,
          description: p.desc,
          spCost,
          unlocked,
          passiveEffect: p.effect,
        });
      }
    }
    return {
      id: `path_${entity.id}_${pathIndex}`,
      name: tpl.name,
      archetypeTag: tpl.archetypeTag,
      themeColor: tpl.themeColor,
      tagline: tpl.tagline,
      nodes,
    } as SkillTreePath;
  }) as [SkillTreePath, SkillTreePath, SkillTreePath];

  return {
    entityId: entity.id,
    generatedBy: 'deterministic',
    characterSummary: entity.className || entity.blurb || `${entity.role} specialization`,
    paths,
  };
}

export function ensureEntitySkillTree(entity: Entity): Entity {
  const maxSlots = entity.maxActiveSkillSlots ?? getMaxActiveSkillSlots(entity.level);
  const tree = entity.skillTree ?? generateDeterministicSkillTree(entity);
  const openerId = tree.paths[0].nodes[0].id;
  const equipped = Array.isArray(entity.equippedSkillIds)
    ? entity.equippedSkillIds
    : Array.from(new Set([openerId, ...entity.skillIds])).slice(0, maxSlots);
  return {
    ...entity,
    skillTree: tree,
    equippedSkillIds: equipped,
    maxActiveSkillSlots: maxSlots,
  };
}

export function findSkillTreeNode(entity: Entity, nodeId: string): SkillTreeNode | undefined {
  if (!entity.skillTree) return undefined;
  for (const path of entity.skillTree.paths) {
    const found = path.nodes.find((n) => n.id === nodeId);
    if (found) return found;
  }
  return undefined;
}

export function getTreeSkillDef(entity: Entity | undefined, skillId: string): SkillDef | undefined {
  if (!entity?.skillTree) return undefined;
  for (const path of entity.skillTree.paths) {
    for (const node of path.nodes) {
      if (node.kind === 'active' && node.unlocked && node.skillDef?.id === skillId) {
        return node.skillDef;
      }
    }
  }
  return undefined;
}

export interface AggregatedPassives {
  derivedBonuses: Record<string, number>;
  hpPctBonus: number;
  mpPctBonus: number;
  lifestealPct: number;
  dotDamageBonusPct: number;
  healBonusPct: number;
  markedDamageBonusPct: number;
  mpRegenBonus: number;
  startCombatStatuses: { key: string; duration: number }[];
  cooldownReduction: number;
}

export function collectEntityPassives(entity: Entity): AggregatedPassives {
  const out: AggregatedPassives = {
    derivedBonuses: {},
    hpPctBonus: 0,
    mpPctBonus: 0,
    lifestealPct: 0,
    dotDamageBonusPct: 0,
    healBonusPct: 0,
    markedDamageBonusPct: 0,
    mpRegenBonus: 0,
    startCombatStatuses: [],
    cooldownReduction: 0,
  };
  if (!entity.skillTree) return out;
  for (const path of entity.skillTree.paths) {
    for (const node of path.nodes) {
      if (!node.unlocked || node.kind !== 'passive' || !node.passiveEffect) continue;
      const pe = node.passiveEffect;
      if (pe.derivedBonuses) {
        for (const [k, v] of Object.entries(pe.derivedBonuses)) {
          out.derivedBonuses[k] = (out.derivedBonuses[k] ?? 0) + v;
        }
      }
      if (pe.hpPctBonus) out.hpPctBonus += pe.hpPctBonus;
      if (pe.mpPctBonus) out.mpPctBonus += pe.mpPctBonus;
      if (pe.lifestealPct) out.lifestealPct += pe.lifestealPct;
      if (pe.dotDamageBonusPct) out.dotDamageBonusPct += pe.dotDamageBonusPct;
      if (pe.healBonusPct) out.healBonusPct += pe.healBonusPct;
      if (pe.markedDamageBonusPct) out.markedDamageBonusPct += pe.markedDamageBonusPct;
      if (pe.mpRegenBonus) out.mpRegenBonus += pe.mpRegenBonus;
      if (pe.startCombatStatus) out.startCombatStatuses.push(pe.startCombatStatus);
      if (pe.cooldownReduction) out.cooldownReduction += pe.cooldownReduction;
    }
  }
  return out;
}

export function canUnlockSkillNode(entity: Entity, nodeId: string): { ok: boolean; reason?: string } {
  if (!entity.skillTree) return { ok: false, reason: 'No skill tree initialized.' };
  const node = findSkillTreeNode(entity, nodeId);
  if (!node) return { ok: false, reason: 'Skill node not found.' };
  if (node.unlocked) return { ok: false, reason: 'Already unlocked.' };
  if (node.tier > 1) {
    const prev = entity.skillTree.paths[node.pathIndex].nodes.find((n) => n.tier === node.tier - 1);
    if (!prev?.unlocked) return { ok: false, reason: `Unlock Tier ${node.tier - 1} in this path first.` };
  }
  const sp = entity.unspentSkillPoints ?? 0;
  if (sp < node.spCost) return { ok: false, reason: `Need ${node.spCost} SP (have ${sp}).` };
  return { ok: true };
}

export function unlockSkillNode(
  entity: Entity,
  nodeId: string,
  ruleset: Ruleset,
  pack: WorldPack,
): { ok: true; entity: Entity; node: SkillTreeNode } | { ok: false; error: string } {
  const prepared = ensureEntitySkillTree(entity);
  const check = canUnlockSkillNode(prepared, nodeId);
  if (!check.ok) return { ok: false, error: check.reason ?? 'Cannot unlock node.' };

  const target = findSkillTreeNode(prepared, nodeId)!;
  const nextPaths = prepared.skillTree!.paths.map((path, pIdx) => {
    if (pIdx !== target.pathIndex) return path;
    return {
      ...path,
      nodes: path.nodes.map((n) => (n.id === nodeId ? { ...n, unlocked: true } : n)),
    };
  }) as [SkillTreePath, SkillTreePath, SkillTreePath];

  const maxSlots = prepared.maxActiveSkillSlots ?? getMaxActiveSkillSlots(prepared.level);
  const nextEquipped = [...(prepared.equippedSkillIds ?? [])];
  if (target.kind === 'active' && target.skillDef && nextEquipped.length < maxSlots && !nextEquipped.includes(target.skillDef.id)) {
    nextEquipped.push(target.skillDef.id);
  }

  const nextSkillIds =
    target.kind === 'active' && target.skillDef && !prepared.skillIds.includes(target.skillDef.id)
      ? [...prepared.skillIds, target.skillDef.id]
      : prepared.skillIds;

  const updated = recalculateEntityDerived(
    {
      ...prepared,
      unspentSkillPoints: (prepared.unspentSkillPoints ?? 0) - target.spCost,
      skillTree: { ...prepared.skillTree!, paths: nextPaths },
      equippedSkillIds: nextEquipped,
      skillIds: nextSkillIds,
      maxActiveSkillSlots: maxSlots,
    },
    ruleset,
    pack,
  );
  return { ok: true, entity: updated, node: { ...target, unlocked: true } };
}

export function equipSkillOnEntity(entity: Entity, skillId: string): { ok: true; entity: Entity } | { ok: false; error: string } {
  const prepared = ensureEntitySkillTree(entity);
  const maxSlots = prepared.maxActiveSkillSlots ?? getMaxActiveSkillSlots(prepared.level);
  const current = prepared.equippedSkillIds ?? [];
  if (current.includes(skillId)) return { ok: true, entity: prepared };
  if (current.length >= maxSlots) return { ok: false, error: `All ${maxSlots} active slots are full. Unequip one first.` };
  const isUnlockedTreeSkill = Boolean(getTreeSkillDef(prepared, skillId));
  const isLegacySkill = prepared.skillIds.includes(skillId);
  if (!isUnlockedTreeSkill && !isLegacySkill) {
    return { ok: false, error: 'Skill is not unlocked.' };
  }
  return { ok: true, entity: { ...prepared, equippedSkillIds: [...current, skillId] } };
}

export function unequipSkillOnEntity(entity: Entity, skillId: string): Entity {
  const prepared = ensureEntitySkillTree(entity);
  return {
    ...prepared,
    equippedSkillIds: (prepared.equippedSkillIds ?? []).filter((id) => id !== skillId),
  };
}

export function reorderEquippedSkillOnEntity(entity: Entity, skillId: string, direction: 'left' | 'right'): Entity {
  const prepared = ensureEntitySkillTree(entity);
  const list = [...(prepared.equippedSkillIds ?? [])];
  const idx = list.indexOf(skillId);
  if (idx === -1) return prepared;
  const swap = direction === 'left' ? idx - 1 : idx + 1;
  if (swap < 0 || swap >= list.length) return prepared;
  [list[idx], list[swap]] = [list[swap], list[idx]];
  return { ...prepared, equippedSkillIds: list };
}

export function respecSkillTree(entity: Entity, ruleset: Ruleset, pack: WorldPack): Entity {
  const prepared = ensureEntitySkillTree(entity);
  let refunded = 0;
  const nextPaths = prepared.skillTree!.paths.map((path, pIdx) => ({
    ...path,
    nodes: path.nodes.map((node) => {
      const keep = pIdx === 0 && node.tier === 1;
      if (node.unlocked && !keep) refunded += node.spCost;
      return { ...node, unlocked: keep };
    }),
  })) as [SkillTreePath, SkillTreePath, SkillTreePath];
  const openerId = nextPaths[0].nodes[0].id;
  const keptEquipped = (prepared.equippedSkillIds ?? []).filter((id) => !id.startsWith(`st_${prepared.id}_`) || id === openerId);
  if (!keptEquipped.includes(openerId)) keptEquipped.unshift(openerId);
  const maxSlots = prepared.maxActiveSkillSlots ?? getMaxActiveSkillSlots(prepared.level);

  return recalculateEntityDerived(
    {
      ...prepared,
      unspentSkillPoints: (prepared.unspentSkillPoints ?? 0) + refunded,
      skillTree: { ...prepared.skillTree!, paths: nextPaths },
      equippedSkillIds: keptEquipped.slice(0, maxSlots),
    },
    ruleset,
    pack,
  );
}

export function autoInvestSkillPoints(entity: Entity, ruleset: Ruleset, pack: WorldPack): Entity {
  let cur = ensureEntitySkillTree(entity);
  for (let guard = 0; guard < 30; guard++) {
    if ((cur.unspentSkillPoints ?? 0) <= 0 || !cur.skillTree) break;
    let nextNode: SkillTreeNode | undefined;
    for (const path of cur.skillTree.paths) {
      nextNode = path.nodes.find((n) => !n.unlocked);
      if (nextNode) break;
    }
    if (!nextNode) break;
    if ((cur.unspentSkillPoints ?? 0) < nextNode.spCost) break;
    const res = unlockSkillNode(cur, nextNode.id, ruleset, pack);
    if (!res.ok) break;
    cur = res.entity;
  }
  return cur;
}

/* ============================================================================
   Optional 1-Shot LLM Thematic Skinning (Math Locked by Engine!)
   ============================================================================ */

const SkillTreeFlavorSchema = z.object({
  characterSummary: z.string().optional(),
  paths: z
    .array(
      z.object({
        name: z.string().min(1),
        archetypeTag: z.string().optional(),
        tagline: z.string().optional(),
        themeColor: z.string().optional(),
        nodes: z
          .array(
            z.object({
              tier: z.number().int().min(1).max(10).optional(),
              name: z.string().min(1),
              description: z.string().optional(),
              element: z
                .enum([
                  'physical',
                  'fire',
                  'ice',
                  'lightning',
                  'cyber',
                  'void',
                  'bleed',
                  'acid',
                  'radiant',
                  'heal',
                  'shield',
                  'buff',
                  'debuff',
                ])
                .optional(),
            }),
          )
          .min(1),
      }),
    )
    .length(3),
});

export function buildSkillTreeGenPrompt(entity: Entity, worldConfig?: WorldConfig): string {
  const base = entity.skillTree ?? generateDeterministicSkillTree(entity);
  const pathOutline = base.paths
    .map((p, i) => `Path ${i + 1} (${p.archetypeTag}): tiers 1..10 (${p.nodes.map((n) => `T${n.tier}:${n.kind}`).join(', ')})`)
    .join('\n');
  return [
    `Thematically name a 3-path x 10-tier RPG skill tree for this character. Use neutral, direct, concise descriptions (no purple prose).`,
    `Character: ${entity.name} | Race: ${entity.race || 'Unspecified'} | Class: ${entity.className || entity.role} | Role: ${entity.role}`,
    `Background: ${entity.background || entity.blurb}`,
    worldConfig?.worldBible ? `World context: ${worldConfig.worldBible.slice(0, 400)}` : '',
    pathOutline,
    'Return STRICT JSON ONLY:',
    '{"characterSummary":"1 concise line","paths":[{"name":"...","archetypeTag":"...","tagline":"...","themeColor":"#hex","nodes":[{"tier":1,"name":"...","description":"short factual line","element":"physical|fire|ice|lightning|cyber|void|bleed|acid|radiant|heal|shield|buff|debuff"}]}]}',
  ]
    .filter(Boolean)
    .join('\n');
}

export function applyLlmSkillTreeFlavor(
  baseTree: CharacterSkillTree,
  rawJson: string,
): { ok: true; tree: CharacterSkillTree } | { ok: false; error: string } {
  const cleaned = rawJson
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/```(?:json)?\s*/gi, '')
    .replace(/```/g, '')
    .trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  const slice = start >= 0 && end > start ? cleaned.slice(start, end + 1) : cleaned;
  let parsedObj: unknown;
  try {
    parsedObj = JSON.parse(slice);
  } catch {
    try {
      parsedObj = JSON.parse(jsonrepair(slice));
    } catch {
      return { ok: false, error: 'Could not parse skill tree JSON.' };
    }
  }
  const validated = SkillTreeFlavorSchema.safeParse(parsedObj);
  if (!validated.success) {
    return { ok: false, error: 'Skill tree JSON did not match 3-path schema.' };
  }

  // Strictly lock engine math, SP costs, unlocked states, cooldowns, MP, and damage mults!
  const nextPaths = baseTree.paths.map((basePath, pIdx) => {
    const flavorPath = validated.data.paths[pIdx];
    const nextNodes = basePath.nodes.map((baseNode, nIdx) => {
      const fn = flavorPath.nodes.find((x) => x.tier === baseNode.tier) ?? flavorPath.nodes[nIdx];
      if (!fn) return baseNode;
      const name = fn.name.trim().slice(0, 42) || baseNode.name;
      const description = fn.description?.trim().slice(0, 140) || baseNode.description;
      return {
        ...baseNode,
        name,
        description,
        skillDef: baseNode.skillDef
          ? {
              ...baseNode.skillDef,
              name,
              description,
              element: fn.element ?? baseNode.skillDef.element,
            }
          : undefined,
      };
    });
    return {
      ...basePath,
      name: flavorPath.name.trim().slice(0, 28) || basePath.name,
      archetypeTag: flavorPath.archetypeTag?.trim().slice(0, 24) || basePath.archetypeTag,
      tagline: flavorPath.tagline?.trim().slice(0, 90) || basePath.tagline,
      themeColor:
        flavorPath.themeColor && /^#[0-9a-f]{3,6}$/i.test(flavorPath.themeColor)
          ? flavorPath.themeColor
          : basePath.themeColor,
      nodes: nextNodes,
    };
  }) as [SkillTreePath, SkillTreePath, SkillTreePath];

  return {
    ok: true,
    tree: {
      ...baseTree,
      generatedBy: 'llm',
      characterSummary: validated.data.characterSummary?.trim() || baseTree.characterSummary,
      paths: nextPaths,
    },
  };
}
