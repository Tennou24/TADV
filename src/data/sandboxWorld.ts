import { createInitialClock } from '../engine/clock';
import { appendFeed } from '../engine/combat';
import { DEFAULT_UI_PREFS } from '../engine/gameEngine';
import { ensureEntitySkillTree } from '../engine/skillTree';
import { recalculateEntityDerived } from '../engine/stats';
import { LifeProfile, LifeSimConfig, LifeStatKey, Season } from '../types/lifeSim';
import { buildCustomSolWorldState } from './solTemplates';
import {
  CodexCategory,
  Entity,
  GambitRule,
  GameMode,
  GameState,
  GameStateSnapshot,
  NodeExit,
  Role,
  SkillDef,
  WorldClassDef,
  WorldConfig,
  WorldNode,
  WorldPack,
  WorldRaceDef,
  WorldRulesetOverrides,
} from '../types/game';
import { EMPTY_USAGE_TOTALS } from '../types/llm';
import { Ruleset } from '../types/ruleset';

export const SANDBOX_WORLD_PACK_ID = 'sandbox_v1';

export interface MechanicPreset {
  id: 'classic_fantasy' | 'scifi_cyber' | 'modern_supernatural' | 'custom';
  label: string;
  tagline: string;
  genreLabel: string;
  currencyName: string;
  currencyShortLabel: string;
  poolLabels: { hp: string; mp: string };
  attributeLabels: Record<string, { label: string; shortLabel: string; description: string }>;
}

export const WORLD_MECHANIC_PRESETS: MechanicPreset[] = [
  {
    id: 'classic_fantasy',
    label: 'Classic Fantasy',
    tagline: 'Swords, sorcery, guilds, and ancient ruins',
    genreLabel: 'Fantasy RPG',
    currencyName: 'Gold',
    currencyShortLabel: 'g',
    poolLabels: { hp: 'Health', mp: 'Mana' },
    attributeLabels: {
      str: { label: 'Strength', shortLabel: 'STR', description: 'Might, melee force, and athletics.' },
      dex: { label: 'Dexterity', shortLabel: 'DEX', description: 'Agility, stealth, and precision.' },
      int: { label: 'Intelligence', shortLabel: 'INT', description: 'Arcane study, lore, and reason.' },
      vit: { label: 'Vitality', shortLabel: 'VIT', description: 'Endurance, grit, and constitution.' },
      wis: { label: 'Wisdom', shortLabel: 'WIS', description: 'Perception, intuition, and resolve.' },
    },
  },
  {
    id: 'scifi_cyber',
    label: 'Sci-Fi / Cyber',
    tagline: 'Megacities, starships, augmentations, and factions',
    genreLabel: 'Sci-Fi RPG',
    currencyName: 'Credits',
    currencyShortLabel: 'cr',
    poolLabels: { hp: 'Vitality', mp: 'Energy' },
    attributeLabels: {
      str: { label: 'Brawn', shortLabel: 'BRW', description: 'Physical force, heavy gear, and close combat.' },
      dex: { label: 'Reflex', shortLabel: 'RFX', description: 'Reaction speed, piloting, and marksmanship.' },
      int: { label: 'Tech', shortLabel: 'TCH', description: 'Hacking, engineering, and systems analysis.' },
      vit: { label: 'Chassis', shortLabel: 'CHS', description: 'Toughness, cyberware tolerance, and stamina.' },
      wis: { label: 'Focus', shortLabel: 'FCS', description: 'Situational awareness, tactics, and composure.' },
    },
  },
  {
    id: 'modern_supernatural',
    label: 'Modern / Supernatural',
    tagline: 'Hidden orders, urban mystery, occult & noir',
    genreLabel: 'Modern Urban RPG',
    currencyName: 'Cash',
    currencyShortLabel: '$',
    poolLabels: { hp: 'Health', mp: 'Will' },
    attributeLabels: {
      str: { label: 'Vigor', shortLabel: 'VIG', description: 'Raw physical strength and brawling.' },
      dex: { label: 'Agility', shortLabel: 'AGI', description: 'Speed, sleight of hand, and aim.' },
      int: { label: 'Occult / Logic', shortLabel: 'LOG', description: 'Investigation, research, and esoteric craft.' },
      vit: { label: 'Grit', shortLabel: 'GRT', description: 'Pain threshold, stamina, and resistance.' },
      wis: { label: 'Insight', shortLabel: 'INS', description: 'Reading people, instincts, and willpower.' },
    },
  },
  {
    id: 'custom',
    label: 'Custom Genre',
    tagline: 'Rename every stat, resource, and currency yourself',
    genreLabel: 'Custom RPG',
    currencyName: 'Coin',
    currencyShortLabel: 'c',
    poolLabels: { hp: 'Health', mp: 'Focus' },
    attributeLabels: {
      str: { label: 'Strength', shortLabel: 'STR', description: 'Physical power.' },
      dex: { label: 'Agility', shortLabel: 'AGI', description: 'Speed and finesse.' },
      int: { label: 'Mind', shortLabel: 'MND', description: 'Knowledge and technique.' },
      vit: { label: 'Endurance', shortLabel: 'END', description: 'Stamina and toughness.' },
      wis: { label: 'Spirit', shortLabel: 'SPR', description: 'Awareness and resolve.' },
    },
  },
];

export interface DraftLoreEntry {
  id: string;
  title: string;
  category: CodexCategory;
  summary: string;
  keywords: string;
  pinned: boolean;
}

export interface DraftPersonEntry {
  id: string;
  name: string;
  kind: 'companion' | 'npc';
  role: Role;
  blurb: string;
  profile?: import('../types/game').CharacterAppearance;
  voice: string;
  never: string;
  samples: string;
  portraitId?: string;
  /** Optional Slice-of-Life fields populated by SoL Autocomplete / Lore Organizer. */
  lifeMeta?: {
    pronouns?: string;
    occupation?: string;
    lovedTags?: string[];
    likedTags?: string[];
    dislikedTags?: string[];
    birthday?: { season: Season; day: number };
    explicitProfile?: CustomWorldDraft['protagonist']['explicitProfile'];
  };
}

export interface DraftSolVenueEntry {
  id: string;
  name: string;
  description: string;
}

export interface DraftSolJobEntry {
  id: string;
  title: string;
  venueId: string;
  statKey: LifeStatKey;
  basePay: number;
}

export interface DraftExitEntry {
  id: string;
  label: string;
  travelMinutes: number;
  uncharted: boolean;
  rumorHook: string;
}

export interface CustomWorldDraft {
  gameMode: GameMode;
  solConfig?: Partial<LifeSimConfig>;
  solVenues?: DraftSolVenueEntry[];
  solJobs?: DraftSolJobEntry[];
  worldName: string;
  genre: string;
  tone: string;
  worldBible: string;
  startingLocationName: string;
  startingRegion: string;
  startingLocationDesc: string;
  startingSafeZone: boolean;
  startingNodeType: WorldNode['nodeType'];
  startingBackgroundId?: string;
  openingNarration: string;
  loreEntries: DraftLoreEntry[];
  races: WorldRaceDef[];
  classes: WorldClassDef[];
  people: DraftPersonEntry[];
  exits: DraftExitEntry[];
  mechanics: {
    presetId: MechanicPreset['id'];
    currencyName: string;
    currencyShortLabel: string;
    startingCurrency: number;
    hpLabel: string;
    mpLabel: string;
    attributeLabels: Record<string, { label: string; shortLabel: string; description: string }>;
  };
  protagonist: {
    name: string;
    age: string;
    pronouns: string;
    race: string;
    className: string;
    role: Role;
    appearance: string;
    profile?: import('../types/game').CharacterAppearance;
    background: string;
    voice: string;
    never: string;
    accentColor: string;
    portraitId?: string;
    portraitFit?: 'cover' | 'contain';
    baseAttributes: Record<string, number>;
    explicitProfile?: Partial<
      Pick<
        LifeProfile,
        | 'preferredTempo'
        | 'turnOns'
        | 'kinkTags'
        | 'dislikes'
        | 'sensitiveSpots'
        | 'anatomy'
        | 'sexRole'
        | 'bedsideVoice'
        | 'sexHabits'
        | 'finishPref'
      >
    >;
  };
}

export function createEmptyWorldDraft(): CustomWorldDraft {
  const preset = WORLD_MECHANIC_PRESETS[0];
  return {
    gameMode: 'rpg',
    worldName: '',
    genre: '',
    tone: '',
    worldBible: '',
    startingLocationName: '',
    startingRegion: '',
    startingLocationDesc: '',
    startingSafeZone: true,
    startingNodeType: 'town',
    startingBackgroundId: undefined,
    openingNarration: '',
    loreEntries: [],
    races: [],
    classes: [],
    people: [],
    exits: [],
    mechanics: {
      presetId: preset.id,
      currencyName: preset.currencyName,
      currencyShortLabel: preset.currencyShortLabel,
      startingCurrency: 25,
      hpLabel: preset.poolLabels.hp,
      mpLabel: preset.poolLabels.mp,
      attributeLabels: structuredClone(preset.attributeLabels),
    },
    protagonist: {
      name: '',
      age: '',
      pronouns: '',
      race: '',
      className: '',
      role: 'DPS',
      appearance: '',
      profile: {},
      background: '',
      voice: '',
      never: '',
      accentColor: '#e2ba74',
      portraitId: undefined,
      portraitFit: 'cover',
      baseAttributes: {
        str: 10,
        dex: 10,
        int: 10,
        vit: 10,
        wis: 10,
      },
    },
  };
}

const GENERIC_SANDBOX_SKILLS: SkillDef[] = [
  {
    id: 'skill_power_strike',
    name: 'Focused Strike',
    description: 'A decisive attack dealing heavy damage.',
    mpCost: 9,
    cooldown: 2,
    range: 'Melee',
    targetType: 'single_enemy',
    powerStat: 'atk',
    damageMult: 1.4,
    damageDice: '1d6',
    threatMult: 1.2,
    tag: 'attack',
  },
  {
    id: 'skill_rally_guard',
    name: 'Hold the Line',
    description: 'Brace defenses and draw enemy attention.',
    mpCost: 8,
    cooldown: 2,
    range: 'Close',
    targetType: 'single_enemy',
    powerStat: 'def',
    damageMult: 0.7,
    threatFlat: 30,
    applyStatus: { key: 'taunted', duration: 2, target: 'target' },
    tag: 'taunt',
  },
  {
    id: 'skill_mend',
    name: 'Quick Mend',
    description: 'Patch up an ally to restore vitality.',
    mpCost: 11,
    cooldown: 1,
    range: 'AnyAlly',
    targetType: 'single_ally',
    powerStat: 'mag',
    healBase: 10,
    healMult: 0.8,
    healDice: '1d6',
    canUseOutOfCombat: true,
    tag: 'heal',
  },
  {
    id: 'skill_ranged_burst',
    name: 'Long Shot',
    description: 'Strike a distant foe from range.',
    mpCost: 9,
    cooldown: 2,
    range: 'Far',
    targetType: 'single_enemy',
    powerStat: 'mag',
    damageMult: 1.25,
    damageDice: '1d6',
    tag: 'attack',
  },
];

export function createSandboxWorldPack(state?: Pick<GameStateSnapshot, 'campaignName' | 'worldConfig' | 'startNodeId' | 'currentNodeId' | 'dynamicItems'>): WorldPack {
  const startNodeId = state?.startNodeId ?? state?.currentNodeId ?? 'node_origin';
  return {
    id: SANDBOX_WORLD_PACK_ID,
    name: state?.campaignName || 'Custom World',
    description: state?.worldConfig?.worldBible || 'A custom interactive world.',
    startNodeId,
    startClock: { day: 1, hour: 9, minute: 0 },
    startCurrencies: { gold: 0 },
    startPartyIds: ['pc_protagonist'],
    startInventory: [],
    nodes: [],
    entities: [],
    mobs: [],
    skills: GENERIC_SANDBOX_SKILLS,
    items: state?.dynamicItems ? [...state.dynamicItems] : [],
    lootTables: [],
    shops: {},
    craftingRecipes: [],
    bountyTemplates: [],
  };
}

export function isSandboxState(state: Pick<GameStateSnapshot, 'worldPackId' | 'worldConfig'>): boolean {
  return state.worldPackId === SANDBOX_WORLD_PACK_ID || (Boolean(state.worldConfig) && state.worldPackId !== 'oakhaven_slice_v1');
}

export function resolveWorldPackForState(
  state: Pick<GameStateSnapshot, 'campaignName' | 'worldPackId' | 'worldConfig' | 'startNodeId' | 'currentNodeId' | 'dynamicItems'>,
  legacyPack: WorldPack,
): WorldPack {
  if (isSandboxState(state)) {
    return createSandboxWorldPack(state);
  }
  if (state.dynamicItems && state.dynamicItems.length > 0) {
    const existingIds = new Set(legacyPack.items.map((i) => i.id));
    const extra = state.dynamicItems.filter((i) => !existingIds.has(i.id));
    if (extra.length > 0) {
      return { ...legacyPack, items: [...legacyPack.items, ...extra] };
    }
  }
  return legacyPack;
}

export function resolveRulesetForState(
  state: Pick<GameStateSnapshot, 'worldConfig'>,
  baseRuleset: Ruleset,
): Ruleset {
  const overrides: WorldRulesetOverrides | undefined = state.worldConfig?.rulesetOverrides;
  if (!overrides) return baseRuleset;

  return {
    ...baseRuleset,
    genre: overrides.genreLabel?.trim() || state.worldConfig?.genre || baseRuleset.genre,
    attributes: baseRuleset.attributes.map((attr) => {
      const custom = overrides.attributeLabels?.[attr.key];
      if (!custom) return attr;
      return {
        ...attr,
        label: custom.label.trim() || attr.label,
        shortLabel: custom.shortLabel.trim() || attr.shortLabel,
        description: custom.description?.trim() ?? attr.description,
      };
    }),
    resourcePools: baseRuleset.resourcePools.map((pool) => {
      if (pool.key === 'hp' && overrides.poolLabels?.hp?.trim()) {
        return { ...pool, label: overrides.poolLabels.hp.trim() };
      }
      if (pool.key === 'mp' && overrides.poolLabels?.mp?.trim()) {
        return { ...pool, label: overrides.poolLabels.mp.trim() };
      }
      return pool;
    }),
    currencies: baseRuleset.currencies.map((curr, index) => {
      if (index !== 0) return curr;
      return {
        ...curr,
        label: overrides.currencyName?.trim() || curr.label,
        shortLabel: overrides.currencyShortLabel?.trim() || curr.shortLabel,
      };
    }),
  };
}

const ACCENT_PALETTE = ['#e2ba74', '#38bdf8', '#34d399', '#f472b6', '#a78bfa', '#fb923c'];

function defaultSkillsForRole(role: Role): string[] {
  if (role === 'Tank') return ['skill_rally_guard', 'skill_power_strike'];
  if (role === 'Healer' || role === 'Support') return ['skill_mend', 'skill_ranged_burst'];
  return ['skill_power_strike', 'skill_ranged_burst'];
}

export function defaultGambitsForRole(role: Role, pack: WorldPack, idPrefix = 'g'): GambitRule[] {
  const hasSkill = (id: string) => pack.skills.some((s) => s.id === id);
  const pickSkill = (preferred: string[], tagFallback?: string) =>
    preferred.find(hasSkill) ?? pack.skills.find((s) => !tagFallback || s.tag === tagFallback)?.id;

  const gambits: GambitRule[] = [];
  if (role === 'Tank') {
    const taunt = pickSkill(['skill_rally_guard', 'skill_shield_taunt'], 'taunt');
    const wall = pickSkill(['skill_shield_wall'], 'buff');
    gambits.push(
      wall
        ? {
            id: `${idPrefix}_guard`,
            label: 'Guard when HP < 45%',
            enabled: true,
            condition: { type: 'self_hp_below_pct', pct: 45, unlessStatus: 'guarding' },
            action: { type: 'skill', skillId: wall, target: 'self' },
          }
        : {
            id: `${idPrefix}_guard`,
            label: 'Guard when HP < 45%',
            enabled: true,
            condition: { type: 'self_hp_below_pct', pct: 45, unlessStatus: 'guarding' },
            action: { type: 'guard' },
          },
    );
    if (taunt) {
      gambits.push({
        id: `${idPrefix}_taunt`,
        label: 'Taunt unfocused enemy',
        enabled: true,
        condition: { type: 'enemy_not_targeting_self' },
        action: { type: 'skill', skillId: taunt, target: 'unfocused_enemy' },
      });
    }
    gambits.push({
      id: `${idPrefix}_atk`,
      label: 'Attack highest threat enemy',
      enabled: true,
      condition: { type: 'always' },
      action: { type: 'basic_attack', target: 'highest_threat_enemy' },
    });
    return gambits;
  }

  if (role === 'Healer' || role === 'Support') {
    const mend = pickSkill(['skill_mend'], 'heal');
    const ranged = pickSkill(['skill_ranged_burst', 'skill_radiant_bolt'], 'attack');
    if (mend) {
      gambits.push({
        id: `${idPrefix}_mend`,
        label: 'Mend ally < 65% HP',
        enabled: true,
        condition: { type: 'ally_hp_below_pct', pct: 65 },
        action: { type: 'skill', skillId: mend, target: 'lowest_ally' },
      });
    }
    if (ranged) {
      gambits.push({
        id: `${idPrefix}_ranged`,
        label: 'Ranged attack fallback',
        enabled: true,
        condition: { type: 'always' },
        action: { type: 'skill', skillId: ranged, target: 'highest_threat_enemy' },
      });
    }
    gambits.push({
      id: `${idPrefix}_atk`,
      label: 'Attack highest threat enemy',
      enabled: true,
      condition: { type: 'always' },
      action: { type: 'basic_attack', target: 'highest_threat_enemy' },
    });
    return gambits;
  }

  const strike = pickSkill(['skill_power_strike'], 'attack');
  if (strike) {
    gambits.push({
      id: `${idPrefix}_strike`,
      label: 'Focused strike on target',
      enabled: true,
      condition: { type: 'always' },
      action: { type: 'skill', skillId: strike, target: 'highest_threat_enemy' },
    });
  }
  gambits.push({
    id: `${idPrefix}_atk`,
    label: 'Focus lowest HP enemy',
    enabled: true,
    condition: { type: 'always' },
    action: { type: 'basic_attack', target: 'lowest_hp_enemy' },
  });
  return gambits;
}

export function createCustomWorldState(
  draft: CustomWorldDraft,
  baseRuleset: Ruleset,
  options: { campaignId: string; seed?: number },
): GameState {
  if (draft.gameMode === 'slice_of_life' && draft.solConfig) {
    return buildCustomSolWorldState(draft, baseRuleset, options);
  }
  const worldName = draft.worldName.trim() || 'Untitled World';
  const genre = draft.genre.trim() || WORLD_MECHANIC_PRESETS.find((p) => p.id === draft.mechanics.presetId)?.genreLabel || 'Roleplay';
  const startNodeId = 'node_origin';
  const startLocName = draft.startingLocationName.trim() || 'Starting Scene';
  const startRegion = draft.startingRegion.trim() || worldName;
  const startLocDesc =
    draft.startingLocationDesc.trim() ||
    draft.worldBible.trim().slice(0, 260) ||
    'The beginning of your story. Describe your first move to bring this scene to life.';

  const startingCurrency = Math.max(0, Math.floor(Number(draft.mechanics.startingCurrency) || 0));
  const worldConfig: WorldConfig = {
    genre,
    tone: draft.tone.trim() || undefined,
    worldBible: draft.worldBible.trim(),
    startingCurrency,
    races: draft.races.filter((r) => r.name.trim()).map((r) => ({ ...r, name: r.name.trim(), description: r.description.trim() })),
    classes: draft.classes.filter((c) => c.name.trim()).map((c) => ({ ...c, name: c.name.trim(), description: c.description.trim() })),
    rulesetOverrides: {
      presetId: draft.mechanics.presetId,
      genreLabel: genre,
      currencyName: draft.mechanics.currencyName.trim() || 'Gold',
      currencyShortLabel: draft.mechanics.currencyShortLabel.trim() || 'g',
      attributeLabels: draft.mechanics.attributeLabels,
      poolLabels: {
        hp: draft.mechanics.hpLabel.trim() || 'Health',
        mp: draft.mechanics.mpLabel.trim() || 'Focus',
      },
    },
  };

  const resolvedRuleset = resolveRulesetForState({ worldConfig }, baseRuleset);
  const sandboxPack = createSandboxWorldPack({
    campaignName: worldName,
    worldConfig,
    startNodeId,
    currentNodeId: startNodeId,
  });

  // Compute effective protagonist attributes (base + selected race/class bonuses)
  const selectedRace = worldConfig.races.find((r) => r.name.toLowerCase() === draft.protagonist.race.trim().toLowerCase());
  const selectedClass = worldConfig.classes.find((c) => c.name.toLowerCase() === draft.protagonist.className.trim().toLowerCase());
  const effectiveAttrs: Record<string, number> = {};
  for (const attr of baseRuleset.attributes) {
    const baseVal = draft.protagonist.baseAttributes[attr.key] ?? attr.defaultValue;
    const raceBonus = selectedRace?.statBonuses?.[attr.key] ?? 0;
    const classBonus = selectedClass?.statBonuses?.[attr.key] ?? 0;
    effectiveAttrs[attr.key] = Math.max(1, Math.min(30, baseVal + raceBonus + classBonus));
  }

  const protagName = draft.protagonist.name.trim() || 'Traveler';
  const protagRole: Role = selectedClass?.role ?? draft.protagonist.role ?? 'DPS';
  const protagBlurbParts = [
    draft.protagonist.race.trim(),
    draft.protagonist.className.trim(),
    draft.protagonist.age.trim() ? `Age ${draft.protagonist.age.trim()}` : '',
  ].filter(Boolean);
  const protagBlurb =
    draft.protagonist.background.trim().slice(0, 140) ||
    (protagBlurbParts.length > 0 ? protagBlurbParts.join(' · ') : 'Protagonist');

  const protagonistBase: Entity = {
    id: 'pc_protagonist',
    name: protagName,
    tier: 2,
    role: protagRole,
    isPlayer: true,
    blurb: protagBlurb,
    monogram: protagName.slice(0, 1).toUpperCase(),
    accentColor: draft.protagonist.accentColor || '#e2ba74',
    portraitId: draft.protagonist.portraitId,
    portraitFit: draft.protagonist.portraitFit ?? 'cover',
    level: 1,
    xp: 0,
    unspentStatPoints: 0,
    unspentSkillPoints: 1,
    buildMode: 'manual',
    baseAttributes: effectiveAttrs,
    pools: { hp: 1, mp: 0 },
    derived: {},
    equipment: Object.fromEntries(baseRuleset.equipmentSlots.map((slot) => [slot.key, null])),
    skillIds: defaultSkillsForRole(protagRole),
    cooldowns: {},
    statuses: [],
    gambits: [],
    defaultBand: protagRole === 'Tank' ? 'Melee' : protagRole === 'Healer' ? 'Far' : 'Close',
    downed: false,
    dead: false,
    deathSaves: { successes: 0, failures: 0 },
    age: draft.protagonist.profile?.age?.trim() || draft.protagonist.age.trim() || undefined,
    pronouns: draft.protagonist.pronouns.trim() || undefined,
    race: draft.protagonist.race.trim() || undefined,
    className: draft.protagonist.className.trim() || undefined,
    appearance: draft.protagonist.appearance.trim() || undefined,
    profile:
      draft.protagonist.profile && Object.values(draft.protagonist.profile).some((v) => v?.trim())
        ? { ...draft.protagonist.profile }
        : undefined,
    background: draft.protagonist.background.trim() || undefined,
    voice: draft.protagonist.voice.trim() || undefined,
    never: draft.protagonist.never.trim() || undefined,
    mood: 'Ready',
  };

  const protagonistReady = ensureEntitySkillTree(protagonistBase);
  const entities: Record<string, Entity> = {
    pc_protagonist: recalculateEntityDerived(protagonistReady, resolvedRuleset, sandboxPack, { fillPools: true }),
  };
  const partyIds: string[] = ['pc_protagonist'];
  const ambientNpcs: WorldNode['ambientNpcs'] = [];
  const portraitOverrides: GameStateSnapshot['portraitOverrides'] = {};

  if (draft.protagonist.portraitId) {
    portraitOverrides.pc_protagonist = {
      portraitId: draft.protagonist.portraitId,
      fit: draft.protagonist.portraitFit ?? 'cover',
    };
  }

  draft.people.forEach((person, idx) => {
    const cleanName = person.name.trim();
    if (!cleanName) return;
    const personProfile =
      person.profile && Object.values(person.profile).some((v) => v?.trim())
        ? { ...person.profile }
        : undefined;
    if (person.kind === 'companion') {
      const id = `npc_start_${idx + 1}`;
      const compBase: Entity = {
        id,
        name: cleanName,
        tier: 2,
        role: person.role || 'Support',
        blurb: person.blurb.trim() || `${person.role} companion`,
        age: personProfile?.age?.trim() || undefined,
        profile: personProfile,
        monogram: cleanName.slice(0, 1).toUpperCase(),
        accentColor: ACCENT_PALETTE[(idx + 1) % ACCENT_PALETTE.length],
        portraitId: person.portraitId,
        portraitFit: 'cover',
        level: 1,
        xp: 0,
        unspentStatPoints: 0,
        unspentSkillPoints: 1,
        buildMode: 'auto',
        baseAttributes: Object.fromEntries(baseRuleset.attributes.map((a) => [a.key, a.defaultValue])),
        pools: { hp: 1, mp: 0 },
        derived: {},
        equipment: Object.fromEntries(baseRuleset.equipmentSlots.map((slot) => [slot.key, null])),
        skillIds: defaultSkillsForRole(person.role || 'Support'),
        cooldowns: {},
        statuses: [],
        gambits: defaultGambitsForRole(person.role || 'Support', sandboxPack, id),
        defaultBand: person.role === 'Tank' ? 'Melee' : 'Close',
        downed: false,
        dead: false,
        deathSaves: { successes: 0, failures: 0 },
        locationNodeId: startNodeId,
        affinity: 10,
        voice: person.voice.trim() || undefined,
        never: person.never.trim() || undefined,
        samples: person.samples
          .split('\n')
          .map((line) => line.trim())
          .filter(Boolean),
        mood: 'Steady',
      };
      const compReady = ensureEntitySkillTree(compBase);
      entities[id] = recalculateEntityDerived(compReady, resolvedRuleset, sandboxPack, { fillPools: true });
      partyIds.push(id);
      if (person.portraitId) {
        portraitOverrides[id] = { portraitId: person.portraitId, fit: 'cover' };
      }
    } else {
      const id = `amb_start_${idx + 1}`;
      ambientNpcs.push({
        id,
        name: cleanName,
        blurb: person.blurb.trim() || 'Local figure',
        profile: personProfile,
        dialogueFlag: `met_${id}`,
        dialogueLine: person.samples.split('\n').map((s) => s.trim()).filter(Boolean)[0] || undefined,
      });
      if (person.portraitId) {
        portraitOverrides[id] = { portraitId: person.portraitId, fit: 'cover' };
      }
    }
  });

  const exits: NodeExit[] = draft.exits
    .filter((ex) => ex.label.trim())
    .map((ex, idx) => ({
      toNodeId: `node_uncharted_${idx + 1}`,
      label: ex.label.trim(),
      travelMinutes: Math.max(5, Number(ex.travelMinutes) || 15),
      uncharted: true,
      rumorHook: ex.rumorHook.trim() || undefined,
    }));

  const startNode: WorldNode = {
    id: startNodeId,
    name: startLocName,
    region: startRegion,
    description: startLocDesc,
    safeZone: draft.startingSafeZone,
    nodeType: draft.startingNodeType || 'town',
    exits,
    ambientNpcs,
    encounterTable: [],
    backgroundId: draft.startingBackgroundId,
  };

  const codex = draft.loreEntries
    .filter((entry) => entry.title.trim() || entry.summary.trim())
    .map((entry, idx) => ({
      id: `codex_init_${idx + 1}`,
      title: entry.title.trim() || `World Lore ${idx + 1}`,
      category: entry.category || 'lore',
      summary: entry.summary.trim(),
      keywords: entry.keywords
        .split(',')
        .map((k) => k.trim())
        .filter(Boolean),
      linkedEntityIds: [],
      visibility: 'player' as const,
      pinned: entry.pinned,
      sourceTurn: 0,
      updatedAt: Date.now(),
    }));

  const nodeBackgroundOverrides: Record<string, string> = {};
  if (draft.startingBackgroundId) {
    nodeBackgroundOverrides[startNodeId] = draft.startingBackgroundId;
  }

  worldConfig.initialEntities = structuredClone(entities);
  worldConfig.initialPartyIds = [...partyIds];
  worldConfig.initialStartNode = structuredClone(startNode);

  const clock = createInitialClock({ day: 1, hour: 9, minute: 0 });
  const snapshot: GameStateSnapshot = {
    version: 1,
    campaignId: options.campaignId,
    campaignName: worldName,
    rulesetId: baseRuleset.id,
    gameMode: draft.gameMode,
    worldPackId: SANDBOX_WORLD_PACK_ID,
    startNodeId,
    worldConfig,
    playMode: 'narrative',
    autoRoll: false,
    rngSeed: options.seed ?? Date.now(),
    turnCount: 0,
    currentNodeId: startNodeId,
    visitedNodeIds: [startNodeId],
    dialogueFlags: [],
    clock,
    currencies: { gold: Math.max(0, Math.floor(Number(draft.mechanics.startingCurrency) || 0)) },
    partyIds,
    benchedCompanionIds: [],
    entities,
    inventory: [],
    shopStock: {},
    bounties: [],
    nodeGatherReadyDay: {},
    nodeChestLooted: {},
    combat: null,
    pendingRoll: null,
    feed: [],
    codex,
    portraitOverrides,
    nodeBackgroundOverrides,
    uiPrefs: { ...DEFAULT_UI_PREFS },
    chapterSummaries: [],
    campaignUsage: { ...EMPTY_USAGE_TOTALS },
    dynamicItems: [],
    ambientNpcState: {},
    dynamicNodes: [startNode],
    resolvedExitTargets: [],
    storyArcs: [],
    storyDirector: {
      pacing: 'balanced',
      proseLength: 'medium',
      dangerLevel: 'standard',
      tensionPhase: 'calm',
      turnsSinceArcBeat: 0,
      turnsSinceEncounter: 0,
      authorNote: '',
      pendingNudge: null,
    },
    storyClocks: [],
    nextIdCounter: 100,
  };

  const openingText =
    draft.openingNarration.trim() ||
    `${protagName} arrives at ${startLocName}. ${startLocDesc}`;

  const withIntro = appendFeed(snapshot, 'narration', openingText, {
    pills: [genre, 'World created'],
  });

  return {
    ...withIntro,
    previousState: null,
  };
}
