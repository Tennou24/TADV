import { z } from 'zod';
import { UsageTotals } from './llm';
import { LifeProfile, LifeSimState, RelationshipState } from './lifeSim';
import { RangeBandSchema } from './ruleset';

export type Role = 'Tank' | 'Healer' | 'DPS' | 'Support' | 'Mob' | 'Merchant' | 'NPC';
export type NpcTier = 0 | 1 | 2;
export type PlayMode = 'terse' | 'narrative';
export type GameMode = 'rpg' | 'slice_of_life' | 'chat';
export type AdvantageMode = 'normal' | 'advantage' | 'disadvantage';

export interface WorldRaceDef {
  id: string;
  name: string;
  description: string;
  statBonuses?: Record<string, number>;
}

export interface WorldClassDef {
  id: string;
  name: string;
  role: Role;
  description: string;
  statBonuses?: Record<string, number>;
  startingTraits?: string[];
}

export interface WorldRulesetOverrides {
  presetId?: 'classic_fantasy' | 'scifi_cyber' | 'modern_supernatural' | 'custom';
  genreLabel?: string;
  currencyName?: string;
  currencyShortLabel?: string;
  attributeLabels?: Record<string, { label: string; shortLabel: string; description?: string }>;
  poolLabels?: { hp?: string; mp?: string };
}

export interface WorldConfig {
  genre: string;
  tone?: string;
  worldBible: string;
  startingCurrency?: number;
  initialEntities?: Record<string, Entity>;
  initialPartyIds?: string[];
  initialStartNode?: WorldNode;
  initialNodes?: WorldNode[];
  initialItems?: ItemDef[];
  initialShopStock?: Record<string, ShopStockEntry[]>;
  initialInventory?: InventoryEntry[];
  races: WorldRaceDef[];
  classes: WorldClassDef[];
  rulesetOverrides?: WorldRulesetOverrides;
}

export interface ActiveStatus {
  key: string;
  label: string;
  remaining: number;
  tickType: 'round' | 'minute';
  sourceId?: string;
}

export interface GambitRule {
  id: string;
  label: string;
  enabled: boolean;
  condition:
    | { type: 'self_hp_below_pct'; pct: number; unlessStatus?: string }
    | { type: 'any_ally_downed' }
    | { type: 'ally_hp_below_pct'; pct: number }
    | { type: 'allies_below_pct_count'; pct: number; count: number }
    | { type: 'enemy_not_targeting_self' }
    | { type: 'enemy_missing_status'; statusKey: string }
    | { type: 'always' };
  action:
    | { type: 'skill'; skillId: string; target: 'self' | 'lowest_ally' | 'downed_ally' | 'highest_threat_enemy' | 'unfocused_enemy' | 'all_allies' | 'all_enemies' }
    | { type: 'basic_attack'; target: 'highest_threat_enemy' | 'lowest_hp_enemy' }
    | { type: 'guard' }
    | { type: 'advance' };
}

export interface SkillDef {
  id: string;
  name: string;
  description: string;
  mpCost: number;
  cooldown: number;
  range: 'Melee' | 'Close' | 'Far' | 'Self' | 'AnyAlly';
  targetType: 'single_enemy' | 'all_enemies' | 'single_ally' | 'all_allies' | 'self';
  powerStat: 'atk' | 'mag' | 'def' | 'none';
  damageMult?: number;
  damageDice?: string;
  healBase?: number;
  healMult?: number;
  healDice?: string;
  threatFlat?: number;
  threatMult?: number;
  revivesDowned?: boolean;
  applyStatus?: {
    key: string;
    duration: number;
    target: 'target' | 'self';
    chance?: number;
  };
  cleanseStatuses?: string[];
  autoHit?: boolean;
  attackBonus?: number;
  canUseOutOfCombat?: boolean;
  tag?: 'attack' | 'taunt' | 'heal' | 'buff' | 'debuff' | 'utility';
  element?: CombatVisualElement;
}

export interface ItemDef {
  id: string;
  name: string;
  type: 'weapon' | 'offhand' | 'armor' | 'trinket' | 'consumable' | 'material';
  rarity: string;
  description: string;
  slot?: string;
  stackable: boolean;
  maxStack: number;
  baseValue: number;
  lifeTags?: string[];
  giftable?: boolean;
  energyRestore?: number;
  moodRestore?: number;
  outfitStyle?: string;
  statModifiers?: Record<string, number>;
  weaponDice?: string;
  weaponRange?: 'Melee' | 'Close' | 'Far';
  consumableEffect?: {
    healHp?: number;
    healMp?: number;
    cleanseStatuses?: string[];
    applyStatus?: { key: string; duration: number };
    revivesDowned?: boolean;
    dropThreatPct?: number;
    guaranteedFlee?: boolean;
    partyHealHp?: number;
    usableInCombat: boolean;
    usableOutOfCombat: boolean;
  };
}

export interface InventoryEntry {
  itemId: string;
  qty: number;
}

export interface LootTableEntry {
  itemId: string;
  weight: number;
  minQty: number;
  maxQty: number;
  dropChance: number;
}

export interface LootTable {
  id: string;
  label: string;
  goldMin: number;
  goldMax: number;
  entries: LootTableEntry[];
}

export interface CraftingRecipe {
  id: string;
  outputItemId: string;
  outputQty: number;
  goldCost: number;
  ingredients: { itemId: string; qty: number }[];
}

export interface ShopStockEntry {
  itemId: string;
  baseQty: number;
  currentQty: number;
  priceOverride?: number;
}

export type SkillNodeKind = 'active' | 'passive';

export interface PassiveEffectDef {
  derivedBonuses?: Record<string, number>;
  hpPctBonus?: number;
  mpPctBonus?: number;
  lifestealPct?: number;
  dotDamageBonusPct?: number;
  healBonusPct?: number;
  markedDamageBonusPct?: number;
  mpRegenBonus?: number;
  startCombatStatus?: { key: string; duration: number };
  cooldownReduction?: number;
}

export interface SkillTreeNode {
  id: string;
  pathIndex: 0 | 1 | 2;
  tier: number;
  kind: SkillNodeKind;
  name: string;
  description: string;
  spCost: number;
  unlocked: boolean;
  skillDef?: SkillDef;
  passiveEffect?: PassiveEffectDef;
}

export interface SkillTreePath {
  id: string;
  name: string;
  archetypeTag: string;
  themeColor: string;
  tagline: string;
  nodes: SkillTreeNode[];
}

export interface CharacterSkillTree {
  entityId: string;
  generatedBy: 'deterministic' | 'llm';
  characterSummary: string;
  paths: [SkillTreePath, SkillTreePath, SkillTreePath];
}

export interface Entity {
  id: string;
  name: string;
  tier: NpcTier;
  role: Role;
  isPlayer?: boolean;
  isEnemy?: boolean;
  blurb: string;
  monogram: string;
  accentColor: string;
  portraitId?: string;
  portraitFit?: 'cover' | 'contain';
  level: number;
  xp: number;
  unspentStatPoints?: number;
  unspentSkillPoints?: number;
  buildMode?: 'manual' | 'auto';
  baseAttributes: Record<string, number>;
  pools: {
    hp: number;
    mp: number;
  };
  derived: Record<string, number>;
  equipment: Record<string, string | null>;
  skillIds: string[];
  equippedSkillIds?: string[];
  maxActiveSkillSlots?: number;
  skillTree?: CharacterSkillTree;
  cooldowns: Record<string, number>;
  statuses: ActiveStatus[];
  gambits: GambitRule[];
  defaultBand: 'Melee' | 'Close' | 'Far';
  downed: boolean;
  dead: boolean;
  deathSaves: {
    successes: number;
    failures: number;
  };
  xpReward?: number;
  goldReward?: number;
  templateId?: string;
  archetype?: EnemyArchetype;
  threatTier?: EnemyThreatTier;
  signatureMove?: string;
  element?: CombatVisualElement;
  lootTableId?: string;
  locationNodeId?: string;
  affinity?: number;
  voice?: string;
  never?: string;
  samples?: string[];
  mood?: string;
  /** Optional rich character creation fields (protagonist & custom cast) */
  age?: string;
  pronouns?: string;
  race?: string;
  className?: string;
  appearance?: string;
  profile?: CharacterAppearance;
  background?: string;
  /** Single-source-of-truth custom sheet fields defined in Editable NPC Sheet Schema */
  customFields?: Record<string, string>;
  /** Location-scoped NPC memory notes (only NPCs present receive events there) */
  memoryNotes?: { id: string; nodeId: string; text: string; day: number }[];
  dialogueFlag?: string;
  dialogueLine?: string;
  lifeProfile?: LifeProfile;
  relationship?: RelationshipState;
}

export interface CharacterAppearance {
  gender?: string;
  age?: string;
  height?: string;
  weight?: string;
  hairStyle?: string;
  hairColor?: string;
  eyeColor?: string;
  /** Bust-Waist-Hip measurements — populated for female characters, omitted otherwise */
  bwh?: string;
  build?: string;
  notableFeatures?: string;
  outfit?: string;
}

export interface AmbientNpcState {
  affinity?: number;
  mood?: string;
  memoryNotes?: { id: string; nodeId: string; text: string; day: number }[];
}

export interface NodeExit {
  toNodeId: string;
  label: string;
  travelMinutes: number;
  uncharted?: boolean;
  rumorHook?: string;
}

export interface EncounterEntry {
  mobIds: string[];
  weight: number;
  label: string;
}

export interface WorldNode {
  id: string;
  name: string;
  region: string;
  description: string;
  safeZone: boolean;
  nodeType: 'town' | 'guild' | 'shop' | 'field' | 'dungeon';
  exits: NodeExit[];
  ambientNpcs: {
    id: string;
    name: string;
    blurb: string;
    profile?: CharacterAppearance;
    dialogueFlag?: string;
    dialogueLine?: string;
  }[];
  encounterTable: EncounterEntry[];
  gatherTableId?: string;
  chestLootTableId?: string;
  innCost?: number;
  hasBountyBoard?: boolean;
  hasShop?: boolean;
  hasCrafting?: boolean;
  /** Optional scene background image stored in global db.assets (kind: 'background') */
  backgroundId?: string;
}

export type BountyObjectiveType =
  | 'onMobKilled'
  | 'onEnemyKeywordKilled'
  | 'onItemLooted'
  | 'onNodeEntered'
  | 'onDialogueFlag'
  | 'onMilestone';

export type ContractDifficulty = 'minor' | 'standard' | 'major' | 'elite';
export type ContractCategory = 'hunt' | 'investigate' | 'deliver' | 'escort' | 'duel' | 'gather';

export interface BountyTemplate {
  id: string;
  title: string;
  description: string;
  objectiveType: BountyObjectiveType;
  targetId: string;
  targetLabel: string;
  requiredCount: number;
  rewardGold: number;
  rewardXp: number;
  rewardItemId?: string;
  rewardItemQty?: number;
  repeatable: boolean;
}

export interface BountyQuest {
  id: string;
  templateId: string;
  title: string;
  description: string;
  objectiveType: BountyObjectiveType;
  targetId: string;
  targetLabel: string;
  progress: number;
  requiredCount: number;
  status: 'available' | 'active' | 'completed' | 'turned_in';
  rewardGold: number;
  rewardXp: number;
  rewardItemId?: string;
  rewardItemQty?: number;
  createdDay: number;
  difficulty?: ContractDifficulty;
  category?: ContractCategory;
  giverName?: string;
  giverNodeId?: string;
  turnInMode?: 'bounty_board' | 'giver_node' | 'anywhere';
  matchKeywords?: string[];
  expiresOnDay?: number;
  isDynamic?: boolean;
}

export interface WorldClock {
  day: number;
  hour: number;
  minute: number;
  totalMinutes: number;
  totalRounds: number;
  lastRefreshDay: number;
}

export type EnemyArchetype = 'bruiser' | 'skirmisher' | 'caster' | 'tank' | 'support' | 'beast';
export type EnemyThreatTier = 'minion' | 'standard' | 'elite' | 'rare' | 'boss' | 'overwhelming';
export type EncounterStakes = 'lethal' | 'non_lethal';

export interface DynamicEnemySpec {
  name: string;
  count?: number;
  blurb?: string;
  archetype?: EnemyArchetype;
  threat?: EnemyThreatTier;
  levelHint?: number;
  band?: 'Melee' | 'Close' | 'Far';
  entityId?: string;
  signatureMove?: string;
  element?: CombatVisualElement;
  accentColor?: string;
}

export interface EnemyTelegraph {
  skillId: string;
  skillName: string;
  targetId: string;
  isAoe?: boolean;
  element: CombatVisualElement;
  turnsRemaining: number;
}

export interface BattleOutcomeReport {
  outcome: 'victory' | 'defeat' | 'yielded' | 'fled' | 'parley';
  encounterLabel: string;
  nodeName: string;
  rounds: number;
  enemiesFaced: string[];
  defeatedEnemies: string[];
  xpGained: number;
  goldGained: number;
  lootNames: string[];
  downedAllies: string[];
  fallenAllies: string[];
  stakes: EncounterStakes;
  summary: string;
}

export interface CombatantSlot {
  entityId: string;
  initiative: number;
  band: 'Melee' | 'Close' | 'Far';
  team: 'party' | 'enemy';
  actedThisRound: boolean;
  movedThisTurn?: boolean;
}

export interface CombatState {
  active: boolean;
  round: number;
  nodeId: string;
  encounterLabel: string;
  stakes?: EncounterStakes;
  turnOrder: CombatantSlot[];
  activeIndex: number;
  enemies: Record<string, Entity>;
  /** Battle-local skills generated for dynamic/outlier enemies */
  battleSkills?: Record<string, SkillDef>;
  /** Active boss/overwhelming telegraphed charges keyed by enemyId */
  enemyTelegraphs?: Record<string, EnemyTelegraph>;
  /** Tracks which boss/overwhelming enemies already entered Phase 2 */
  enemyPhaseShifted?: Record<string, boolean>;
  /** threat[enemyId][allyId] = numeric threat */
  threat: Record<string, Record<string, number>>;
  lootAwarded?: boolean;
  lastOutcome?: 'ongoing' | 'victory' | 'defeat' | 'fled' | 'yielded' | 'parley';
}

export interface DiceTermResult {
  expression: string;
  kept: number[];
  dropped: number[];
  subtotal: number;
}

export interface DiceRollResult {
  formula: string;
  terms: DiceTermResult[];
  flatModifier: number;
  total: number;
  naturalD20: number | null;
  crit: boolean;
  fumble: boolean;
  dc?: number;
  passed?: boolean;
  advantageMode: AdvantageMode;
  summary: string;
}

export interface RollModifierOption {
  id: string;
  label: string;
  expression: string; // e.g., "+2", "+1d4", "-1"
  enabled: boolean;
}

export type PendingRollPurpose =
  | { kind: 'player_attack'; actorId: string; targetId: string; weaponRange: 'Melee' | 'Close' | 'Far' }
  | { kind: 'player_skill'; actorId: string; skillId: string; targetId: string }
  | { kind: 'flee'; actorId: string }
  | { kind: 'gather'; nodeId: string }
  | { kind: 'death_save'; actorId: string }
  | {
      kind: 'llm_check';
      label: string;
      originalUserMessage: string;
      targetId: string;
      contextNote?: string;
    };

export interface PendingRollRequest {
  id: string;
  label: string;
  actorId: string;
  actorName: string;
  formula: string;
  dc?: number;
  critThreshold: number;
  advantageMode: AdvantageMode;
  optionalModifiers: RollModifierOption[];
  purpose: PendingRollPurpose;
}

export type FeedEntryKind = 'narration' | 'system' | 'dice' | 'combat' | 'loot' | 'quest' | 'speech' | 'warning';

export type SpeechStyle = 'inline_tag' | 'avatar_bubble';
export type BattleViewMode = 'stage' | 'feed';

export interface PortraitRef {
  portraitId: string;
  fit: 'cover' | 'contain';
}

export interface UiPrefs {
  speechStyle: SpeechStyle;
  battleViewMode: BattleViewMode;
}

export type CodexCategory = 'lore' | 'location' | 'npc' | 'faction' | 'item' | 'rumor' | 'event';
export type CodexVisibility = 'player' | 'hidden_gm';

export interface CodexEntry {
  id: string;
  title: string;
  category: CodexCategory;
  summary: string;
  keywords: string[];
  linkedEntityIds: string[];
  visibility: CodexVisibility;
  pinned: boolean;
  sourceTurn?: number;
  updatedAt: number;
}

export interface FeedEntry {
  id: string;
  timestampDay: number;
  timestampTime: string;
  kind: FeedEntryKind;
  text: string;
  /** Optional modified Hepburn romaji line (displayed above italic English `text` in romaji_en SoL worlds). */
  romaji?: string;
  /** Optional alternative text versions for Swipe / Regenerate controls. */
  alternatives?: string[];
  activeAltIndex?: number;
  speaker?: {
    id: string;
    name: string;
    role: Role;
    monogram: string;
    accentColor: string;
    portraitId?: string;
    portraitFit?: 'cover' | 'contain';
    emotion?: string;
  };
  targetLabel?: string;
  pills?: string[];
  /** Compact usage/cache pill under AI messages, e.g. "2.4k in (82% cached) · 180 out · $0.002" */
  usagePill?: string;
  /** Links this message to its Raw Request Inspector record */
  inspectorId?: string;
}

export type CombatVisualElement =
  | 'physical'
  | 'fire'
  | 'ice'
  | 'lightning'
  | 'cyber'
  | 'void'
  | 'bleed'
  | 'acid'
  | 'radiant'
  | 'heal'
  | 'shield'
  | 'buff'
  | 'debuff';

export interface CombatStageSnapshot {
  round: number;
  partyHp: Record<string, number>;
  partyMp: Record<string, number>;
  partyDowned: Record<string, boolean>;
  partyDead: Record<string, boolean>;
  partyStatuses: Record<string, ActiveStatus[]>;
  enemyHp: Record<string, number>;
  enemyDead: Record<string, boolean>;
  enemyStatuses: Record<string, ActiveStatus[]>;
  bands: Record<string, 'Melee' | 'Close' | 'Far'>;
  threat: Record<string, Record<string, number>>;
}

export interface CombatAnimEvent {
  id: string;
  type:
    | 'encounter_start'
    | 'turn_start'
    | 'attack'
    | 'skill'
    | 'heal'
    | 'buff'
    | 'debuff'
    | 'dot'
    | 'hot'
    | 'guard'
    | 'move'
    | 'flee'
    | 'death_save'
    | 'skip'
    | 'telegraph'
    | 'phase_shift'
    | 'interrupt'
    | 'yield'
    | 'victory'
    | 'defeat';
  actorId: string;
  actorName: string;
  actorTeam: 'party' | 'enemy';
  targetIds: string[];
  label: string;
  hit?: boolean;
  crit?: boolean;
  fumble?: boolean;
  value?: number;
  statusKey?: string;
  statusLabel?: string;
  isRanged?: boolean;
  isAoe?: boolean;
  element: CombatVisualElement;
  summary: string;
  lootPills?: string[];
  snapshot: CombatStageSnapshot;
}

export interface StoryArcStage {
  title: string;
  summary: string;
  objective: string;
  resolutionHint?: string;
}

export interface StoryArc {
  id: string;
  title: string;
  premise: string;
  status: 'active' | 'completed';
  arcType?: 'main' | 'companion' | 'faction' | 'mystery';
  involvedIds: string[];
  completedStageSummaries: string[];
  clues?: string[];
  deadlineDay?: number;
  consequenceFlags: Record<string, string>;
  currentStage: StoryArcStage | null;
}

export type StoryPacingMode = 'slow_burn' | 'balanced' | 'fast_paced';
export type ProseLengthPref = 'short' | 'medium' | 'detailed';
export type DangerLevel = 'story' | 'standard' | 'hardcore';
export type TensionPhase = 'calm' | 'rising' | 'climax' | 'aftermath';
export type DirectorNudge =
  | 'introduce_hook'
  | 'escalate'
  | 'breathing_room'
  | 'plot_twist'
  | 'advance_arc';

export interface StoryClock {
  id: string;
  label: string;
  kind: 'threat' | 'mystery' | 'opportunity';
  filled: number;
  segments: 4 | 6 | 8;
  onCompleteHint: string;
  completed?: boolean;
}

export interface StoryDirectorState {
  pacing: StoryPacingMode;
  proseLength: ProseLengthPref;
  dangerLevel: DangerLevel;
  tensionPhase: TensionPhase;
  turnsSinceArcBeat: number;
  turnsSinceEncounter: number;
  /** Player-editable Scene Direction / Author's Note (injected in blk_volatile_tail — never breaks cache!) */
  authorNote: string;
  /** One-shot pacing nudge cleared automatically after the next LLM turn */
  pendingNudge?: DirectorNudge | null;
}

export interface AutoBackupEntry {
  id: string;
  label: string;
  createdAt: number;
  day: number;
  nodeId: string;
  state: GameStateSnapshot;
}

export interface GameStateSnapshot {
  version: number;
  campaignId: string;
  campaignName: string;
  rulesetId: string;
  gameMode?: GameMode;
  worldPackId?: string;
  startNodeId?: string;
  worldConfig?: WorldConfig;
  playMode: PlayMode;
  autoRoll: boolean;
  rngSeed: number;
  turnCount: number;
  currentNodeId: string;
  visitedNodeIds: string[];
  dialogueFlags: string[];
  clock: WorldClock;
  currencies: Record<string, number>;
  partyIds: string[];
  benchedCompanionIds: string[];
  entities: Record<string, Entity>;
  inventory: InventoryEntry[];
  shopStock: Record<string, ShopStockEntry[]>;
  bounties: BountyQuest[];
  nodeGatherReadyDay: Record<string, number>;
  nodeChestLooted: Record<string, boolean>;
  combat: CombatState | null;
  lastBattleReport?: BattleOutcomeReport | null;
  pendingRoll: PendingRollRequest | null;
  feed: FeedEntry[];
  codex: CodexEntry[];
  /** Maps entityId, ambientNpcId, or mob templateId -> portrait reference in global db.assets */
  portraitOverrides: Record<string, PortraitRef>;
  /** Maps nodeId -> background assetId in global db.assets */
  nodeBackgroundOverrides?: Record<string, string>;
  uiPrefs: UiPrefs;
  chapterSummaries: string[];
  campaignUsage: UsageTotals;
  /** Dynamically generated items created during play (merged into sandbox/live WorldPack) */
  dynamicItems?: ItemDef[];
  /** Tracked affinity, mood, and location-scoped memories for ambient room NPCs */
  ambientNpcState?: Record<string, AmbientNpcState>;
  /** Permanently committed Fog-of-War expanded nodes generated during play */
  dynamicNodes: WorldNode[];
  /** Exit overrides when an uncharted exit gets expanded into a charted node */
  resolvedExitTargets: string[];
  /** Multi-part dynamic story arcs ("Director Beat") */
  storyArcs: StoryArc[];
  /** Story Director pacing, tone, author's note & one-shot steering nudges */
  storyDirector?: StoryDirectorState;
  /** Progress clocks tracking escalating threats, mysteries, or opportunities */
  storyClocks?: StoryClock[];
  /** Optional Slice of Life deterministic state (present only in gameMode === 'slice_of_life'). */
  lifeSim?: LifeSimState;
  nextIdCounter: number;
}

export interface GameState extends GameStateSnapshot {
  /** Strictly 1-turn backup for Undo Last (no full rewind tree). */
  previousState: GameStateSnapshot | null;
}

export const WorldPackSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  description: z.string(),
  startNodeId: z.string().min(1),
  startClock: z.object({
    day: z.number().int().min(1),
    hour: z.number().int().min(0).max(23),
    minute: z.number().int().min(0).max(59),
  }),
  startCurrencies: z.record(z.string(), z.number().int().nonnegative()),
  startPartyIds: z.array(z.string()).min(1),
  startInventory: z.array(z.object({ itemId: z.string(), qty: z.number().int().positive() })),
  nodes: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      region: z.string(),
      description: z.string(),
      safeZone: z.boolean(),
      nodeType: z.enum(['town', 'guild', 'shop', 'field', 'dungeon']),
      exits: z.array(
        z.object({
          toNodeId: z.string(),
          label: z.string(),
          travelMinutes: z.number().int().min(0),
          uncharted: z.boolean().optional(),
          rumorHook: z.string().optional(),
        }),
      ),
      ambientNpcs: z.array(
        z.object({
          id: z.string(),
          name: z.string(),
          blurb: z.string(),
          profile: z.any().optional(),
          dialogueFlag: z.string().optional(),
          dialogueLine: z.string().optional(),
        }),
      ),
      encounterTable: z.array(
        z.object({
          mobIds: z.array(z.string()).min(1),
          weight: z.number().positive(),
          label: z.string(),
        }),
      ),
      gatherTableId: z.string().optional(),
      chestLootTableId: z.string().optional(),
      innCost: z.number().int().nonnegative().optional(),
      hasBountyBoard: z.boolean().optional(),
      hasShop: z.boolean().optional(),
      hasCrafting: z.boolean().optional(),
    }),
  ).min(1),
  entities: z.array(z.any()),
  mobs: z.array(z.any()),
  skills: z.array(z.any()),
  items: z.array(z.any()),
  lootTables: z.array(z.any()),
  shops: z.record(
    z.string(),
    z.array(
      z.object({
        itemId: z.string(),
        baseQty: z.number().int().positive(),
        currentQty: z.number().int().nonnegative(),
        priceOverride: z.number().int().positive().optional(),
      }),
    ),
  ),
  craftingRecipes: z.array(
    z.object({
      id: z.string(),
      outputItemId: z.string(),
      outputQty: z.number().int().positive(),
      goldCost: z.number().int().nonnegative(),
      ingredients: z.array(z.object({ itemId: z.string(), qty: z.number().int().positive() })),
    }),
  ),
  bountyTemplates: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      description: z.string(),
      objectiveType: z.enum([
        'onMobKilled',
        'onEnemyKeywordKilled',
        'onItemLooted',
        'onNodeEntered',
        'onDialogueFlag',
        'onMilestone',
      ]),
      targetId: z.string(),
      targetLabel: z.string(),
      requiredCount: z.number().int().positive(),
      rewardGold: z.number().int().nonnegative(),
      rewardXp: z.number().int().nonnegative(),
      rewardItemId: z.string().optional(),
      rewardItemQty: z.number().int().positive().optional(),
      repeatable: z.boolean(),
    }),
  ),
});

export interface WorldPack {
  id: string;
  name: string;
  description: string;
  startNodeId: string;
  startClock: { day: number; hour: number; minute: number };
  startCurrencies: Record<string, number>;
  startPartyIds: string[];
  startInventory: InventoryEntry[];
  nodes: WorldNode[];
  entities: Omit<Entity, 'derived' | 'pools' | 'cooldowns' | 'statuses' | 'downed' | 'dead' | 'deathSaves'>[];
  mobs: Omit<Entity, 'derived' | 'pools' | 'cooldowns' | 'statuses' | 'downed' | 'dead' | 'deathSaves'>[];
  skills: SkillDef[];
  items: ItemDef[];
  lootTables: LootTable[];
  shops: Record<string, ShopStockEntry[]>;
  craftingRecipes: CraftingRecipe[];
  bountyTemplates: BountyTemplate[];
}

export const RangeBandOrder: Record<'Melee' | 'Close' | 'Far', number> = {
  Melee: 0,
  Close: 1,
  Far: 2,
};

export type { z };
export { RangeBandSchema };
