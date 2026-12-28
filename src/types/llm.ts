export type ApiProviderKind = 'openrouter' | 'custom_oai';

export type StructuredOutputMode = 'json_schema' | 'json_object' | 'prompt_only_repair';

export type OpenRouterCacheMode = 'off' | 'auto' | 'explicit';

/**
 * SillyTavern-style Prompt Post-Processing.
 * - `none`: emit prompt blocks as-is (frozen history chunks as consecutive `user` messages).
 * - `merge`: merge consecutive same-role messages.
 * - `semi_strict`: replay the feed as alternating `user` (player) / `assistant` (narrator, NPCs, engine)
 *   turns, merge consecutive roles, keep only the leading system prompt (later system blocks fold into `user`).
 * - `strict`: `semi_strict` + the first non-system message is always `user` (static opener when needed).
 */
export type PromptPostProcessing = 'none' | 'merge' | 'semi_strict' | 'strict';

export type CacheTtl = '5m' | '1h';

export type LlmTaskKind =
  | 'main_rp'
  | 'intent_parser'
  | 'director_beat'
  | 'npc_sheet_gen'
  | 'skill_tree_gen'
  | 'world_expansion'
  | 'world_builder'
  | 'compaction';

export const LLM_TASK_LABELS: Record<LlmTaskKind, string> = {
  main_rp: 'Main RP / Narrator',
  intent_parser: 'Intent Parser',
  director_beat: 'Director Beat',
  npc_sheet_gen: 'NPC Sheet Gen',
  skill_tree_gen: 'Skill Tree Skinning',
  world_expansion: 'World Expansion',
  world_builder: 'World Builder & Lore Organizer',
  compaction: 'Compaction / Summary',
};

export interface ModelOption {
  id: string;
  name: string;
  contextLength?: number;
  pricingHint?: string;
}

export type NovelAiEffort = 'high' | 'medium';

export interface NovelAiSettings {
  enabled: boolean;
  apiKey: string;
  baseUrl: string;
  model: string;
  effort: NovelAiEffort;
  defaultPositiveTags: string;
  defaultNegativePrompt: string;
  steps: number;
  scale: number;
  cfgRescale: number;
  sampler: string;
  noiseSchedule: string;
  portraitWidth: number;
  portraitHeight: number;
  backgroundWidth: number;
  backgroundHeight: number;
}

export interface OpenRouterCacheSettings {
  cachingMode: OpenRouterCacheMode;
  ttl: CacheTtl;
  stickySessionId: boolean;
  providerOrder: string; // comma-separated optional provider slugs
  xOpenRouterCache: boolean;
}

export type CustomOaiProtocol = 'chat_completions' | 'responses' | 'gemini_native';

export interface CustomOaiCacheSettings {
  apiProtocol?: CustomOaiProtocol;
  stream?: boolean;
  promptCacheKey: boolean;
  forwardCacheControl: boolean; // OFF by default to prevent 400s on strict servers
  includeUsage: boolean;
  cacheOptionsJson: string;
  inputRatePer1M: number;
  cachedRatePer1M: number;
  outputRatePer1M: number;
}

export interface ApiProfile {
  id: string;
  name: string;
  provider: ApiProviderKind;
  baseUrl: string;
  apiKey: string;
  model: string;
  temperature: number;
  topP: number;
  maxTokens: number;
  /** Soft context-window budget (tokens) used for HUD fill % and Usage meter (does not truncate requests). */
  contextBudgetTokens: number;
  frequencyPenalty: number;
  presencePenalty: number;
  customHeadersJson: string;
  extraBodyJson: string;
  structuredOutputMode: StructuredOutputMode;
  /** Message-role post-processing (defaults to `none`). */
  promptPostProcessing?: PromptPostProcessing;
  openrouter: OpenRouterCacheSettings;
  customOai: CustomOaiCacheSettings;
}

export type PromptCacheTier = 'static' | 'semi_static' | 'append_only' | 'volatile';

export interface PromptBlock {
  id: string;
  label: string;
  role: 'system' | 'user';
  cacheTier: PromptCacheTier;
  cacheable: boolean;
  enabled: boolean;
  content: string;
}

export type NpcFieldType = 'text' | 'textarea' | 'number' | 'list';
export type NpcUiPlacement = 'header' | 'body' | 'anti_bleed';

export interface NpcSheetFieldDef {
  key: string;
  label: string;
  type: NpcFieldType;
  defaultValue: string;
  required: boolean;
  uiPlacement: NpcUiPlacement;
  cacheTier: 'static' | 'volatile';
  genInstruction: string;
}

export interface UsageTotals {
  calls: number;
  freshInputTokens: number;
  cachedReadTokens: number;
  cacheWriteTokens: number;
  outputTokens: number;
  reasoningTokens: number;
  totalTokens: number;
  costUsd: number;
  cacheDiscountUsd: number;
}

export interface TurnUsageRecord {
  id: string;
  timestamp: number;
  task: LlmTaskKind;
  profileName: string;
  model: string;
  freshInputTokens: number;
  cachedReadTokens: number;
  cacheWriteTokens: number;
  outputTokens: number;
  reasoningTokens: number;
  totalTokens: number;
  costUsd: number;
  cacheDiscountUsd: number;
  hitRatePct: number;
  cacheFloorWarning?: string;
}

export interface BlockTelemetry {
  id: string;
  label: string;
  tier: PromptCacheTier;
  cacheable: boolean;
  estTokens: number;
  hash: string;
  chunkHashes?: string[];
}

export interface PrefixHashDiff {
  blockId: string;
  label: string;
  tier: PromptCacheTier;
  changed: boolean;
  appended?: boolean;
  prevHash?: string;
  nextHash: string;
  estTokens: number;
}

export interface RequestInspectorRecord {
  id: string;
  timestamp: number;
  campaignId?: string;
  strictIsolated?: boolean;
  requestId?: string;
  task: LlmTaskKind;
  profileName: string;
  model: string;
  url: string;
  headers: Record<string, string>;
  payload: unknown;
  blockBreakdown: BlockTelemetry[];
  prefixDiffs: PrefixHashDiff[];
  rawUsage?: Record<string, unknown>;
  rawResponse: string;
  parseError?: string;
  warningPills?: string[];
  usage?: TurnUsageRecord;
}

export interface PendingLlmFailure {
  id: string;
  userMessage: string;
  targetId: string;
  rawOutput: string;
  errorMessage: string;
  inspectorId?: string;
}

export interface LlmGlobalSettings {
  version: number;
  promptContractVersion?: number;
  profiles: ApiProfile[];
  mainProfileId: string;
  useMainProfileForAll: boolean;
  taskRoutes: Record<LlmTaskKind, string>;
  dedicatedFastParserFirst: boolean;
  strictVoiceIsolation: boolean;
  autoCompactEnabled: boolean;
  autoCompactThresholdPct: number;
  rollingAutoBackupEnabled: boolean;
  promptBlocksByTask: Record<LlmTaskKind, PromptBlock[]>;
  npcSheetSchema: NpcSheetFieldDef[];
  novelAi: NovelAiSettings;
  allTimeUsage: UsageTotals;
}

export interface LlmSegment {
  type: 'narration' | 'speech';
  text: string;
  /** Optional modified Hepburn romaji emitted only in slice_of_life romaji_en worlds. */
  romaji?: string;
  speaker?: string;
  speakerId?: string;
  role?: string;
  emotion?: string;
}

export interface LlmRollRequest {
  label: string;
  formula: string;
  dc?: number;
  advantageMode?: 'normal' | 'advantage' | 'disadvantage';
  actorId?: string;
  contextNote?: string;
}

export interface LlmCodexOp {
  op: 'record_fact';
  title: string;
  category: 'lore' | 'location' | 'npc' | 'faction' | 'item' | 'rumor' | 'event';
  summary: string;
  keywords: string[];
  linkedEntityIds?: string[];
  visibility?: 'player' | 'hidden_gm';
  pinned?: boolean;
}

export interface ProposedMemoryNote {
  entityId: string;
  entityName: string;
  note: string;
  accepted: boolean;
}

export interface ProposedCodexFact {
  title: string;
  category: 'lore' | 'location' | 'npc' | 'faction' | 'item' | 'rumor' | 'event';
  summary: string;
  keywords: string[];
  linkedEntityIds: string[];
  visibility: 'player' | 'hidden_gm';
  pinned: boolean;
  accepted: boolean;
}

export interface CompactionDraft {
  removeCount: number;
  keepCount: number;
  chapterSummary: string;
  proposedCodex: ProposedCodexFact[];
  proposedMemories: ProposedMemoryNote[];
  usedOfflineFallback: boolean;
}

export interface PendingExpansionState {
  fromNodeId: string;
  toNodeId: string;
  label: string;
  rumorHook?: string;
  travelMinutes: number;
}

export type LlmEngineOp =
  | { op: 'travel'; toNodeId: string }
  | {
      op: 'discover_location';
      name: string;
      region?: string;
      description?: string;
      mode?: 'rumor' | 'enter';
      safeZone?: boolean;
      nodeType?: 'town' | 'guild' | 'shop' | 'field' | 'dungeon';
      travelMinutes?: number;
      rumorHook?: string;
      hasShop?: boolean;
      hasBountyBoard?: boolean;
      innCost?: number;
      ambientNpcs?: { name: string; blurb: string; profile?: import('./game').CharacterAppearance; dialogueLine?: string }[];
    }
  | {
      op: 'start_encounter';
      encounterLabel?: string;
      stakes?: 'lethal' | 'non_lethal';
      mobIds?: string[];
      enemies?: import('./game').DynamicEnemySpec[];
    }
  | {
      op: 'add_enemies';
      enemies: import('./game').DynamicEnemySpec[];
      reason?: string;
    }
  | {
      op: 'end_combat';
      outcome: 'fled' | 'yielded' | 'parley';
      summary: string;
    }
  | { op: 'attack'; targetId: string }
  | { op: 'skill'; skillId: string; targetId: string }
  | { op: 'guard' }
  | { op: 'move'; direction: 'advance' | 'retreat' }
  | { op: 'flee' }
  | { op: 'use_item'; itemId: string; targetId?: string }
  | { op: 'talk_ambient'; npcId: string }
  | { op: 'accept_bounty'; questId: string }
  | {
      op: 'ad_hoc_action';
      actorId?: string;
      targetId: string;
      damage: number;
      description: string;
      statusKey?: string;
      statusDuration?: number;
    }
  | { op: 'grant_affinity'; entityId: string; delta: number }
  | { op: 'add_npc_memory'; entityId: string; note: string }
  | { op: 'adjust_hp'; entityId: string; delta: number }
  | { op: 'adjust_mp'; entityId: string; delta: number }
  | {
      op: 'start_story_arc';
      title: string;
      premise: string;
      arcType?: 'main' | 'companion' | 'faction' | 'mystery';
      stageTitle?: string;
      objective: string;
      resolutionHint?: string;
      deadlineDays?: number;
    }
  | {
      op: 'advance_story_arc';
      arcId?: string;
      arcTitle?: string;
      completedSummary: string;
      addClue?: string;
      consequenceFlags?: Record<string, string>;
      arcCompleted?: boolean;
      nextStageTitle?: string;
      nextStageSummary?: string;
      nextStageObjective?: string;
    }
  | {
      op: 'create_contract';
      title: string;
      description: string;
      category?: 'hunt' | 'investigate' | 'deliver' | 'escort' | 'duel' | 'gather';
      objectiveType?:
        | 'onMobKilled'
        | 'onEnemyKeywordKilled'
        | 'onItemLooted'
        | 'onNodeEntered'
        | 'onDialogueFlag'
        | 'onMilestone';
      targetLabel: string;
      matchKeywords?: string[];
      requiredCount?: number;
      difficulty?: 'minor' | 'standard' | 'major' | 'elite';
      giverName?: string;
      expiresInDays?: number;
      autoAccept?: boolean;
    }
  | { op: 'progress_contract'; questId?: string; title?: string; delta?: number; complete?: boolean }
  | { op: 'complete_contract'; questId?: string; title?: string }
  | {
      op: 'start_clock';
      label: string;
      kind: 'threat' | 'mystery' | 'opportunity';
      segments: 4 | 6 | 8;
      onCompleteHint: string;
    }
  | { op: 'tick_clock'; clockId?: string; label?: string; delta?: number }
  | {
      op: 'grant_item';
      itemId?: string;
      name: string;
      type?: 'weapon' | 'armor' | 'offhand' | 'trinket' | 'consumable' | 'material';
      rarity?: 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary';
      slot?: string;
      qty?: number;
      description?: string;
      baseValue?: number;
      statModifiers?: Record<string, number>;
      consumableEffect?: {
        hpRestore?: number;
        mpRestore?: number;
        cleanse?: boolean;
        usableInCombat?: boolean;
        usableOutOfCombat?: boolean;
      };
    }
  | { op: 'remove_item'; itemId?: string; name?: string; qty?: number }
  | { op: 'adjust_currency'; delta: number; reason?: string }
  | { op: 'equip_item'; entityId?: string; itemId?: string; name?: string }
  | {
      op: 'register_shop';
      items: {
        itemId?: string;
        name: string;
        type?: 'weapon' | 'armor' | 'offhand' | 'trinket' | 'consumable' | 'material';
        rarity?: 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary';
        slot?: string;
        qty?: number;
        description?: string;
        baseValue?: number;
        priceOverride?: number;
        statModifiers?: Record<string, number>;
      }[];
    }
  | {
      op: 'spawn_npc';
      name: string;
      blurb: string;
      profile?: import('./game').CharacterAppearance;
      dialogueLine?: string;
      role?: string;
    }
  | {
      op: 'recruit_companion';
      name: string;
      entityId?: string;
      role?: 'Tank' | 'Healer' | 'DPS' | 'Support';
      blurb?: string;
      profile?: import('./game').CharacterAppearance;
      voice?: string;
      never?: string;
      samples?: string[];
      addToParty?: boolean;
    }
  | { op: 'leave_party'; entityId?: string; name?: string }
  | { op: 'set_mood'; entityId: string; mood: string }
  | { op: 'apply_status'; entityId: string; statusKey: string; duration?: number }
  | { op: 'clear_status'; entityId: string; statusKey: string }
  | { op: 'set_flag'; flag: string }
  | { op: 'advance_time'; minutes: number }
  | { op: 'rest'; kind: 'short' | 'long' }
  | { op: 'grant_xp'; tier: 'minor' | 'moderate' | 'major'; amount?: number; reason?: string }
  // Bounded Slice-of-Life ops (strictly ignored outside slice_of_life mode)
  | { op: 'adjust_bond'; entityId: string; delta: number; reason?: string }
  | { op: 'adjust_life_stat'; stat: 'charm' | 'wit' | 'craft' | 'fitness' | 'empathy'; xpDelta: number }
  | { op: 'adjust_energy_mood'; energyDelta?: number; moodDelta?: number }
  | { op: 'gift_item'; entityId: string; itemId: string }
  | { op: 'log_relationship_milestone'; entityId: string; label: string }
  | { op: 'propose_date'; entityId: string; venueNodeId?: string; dayOffset?: number; slot?: 'morning' | 'afternoon' | 'evening' | 'night'; kind?: 'hangout' | 'date' }
  | { op: 'send_phone_ping'; entityId: string; text: string }
  | { op: 'update_life_profile_discovery'; entityId: string; tag: string; reaction: 'loved' | 'liked' | 'disliked' | 'hated' }
  // Stage 7 opt-in explicit sex ops (deterministically gated on pre-turn canBeIntimate)
  | { op: 'begin_scene'; partnerIds: string[]; tempo?: 'gentle' | 'steady' | 'rough'; position?: string }
  | { op: 'escalate_intimacy'; partnerIds?: string[]; targetHeat?: 0 | 1 | 2 | 3; act?: string; tempo?: 'gentle' | 'steady' | 'rough'; position?: string };

export interface ParsedTurnEnvelope {
  segments: LlmSegment[];
  engine_ops: LlmEngineOp[];
  codex_ops: LlmCodexOp[];
  roll_request?: LlmRollRequest;
  turn_cost: 'free' | 'action';
  /** Optional Stage 7 heat rung (0 non-sexual, 1 tension/kiss, 2 heavy foreplay/oral, 3 explicit main act/orgasm). */
  heat?: 0 | 1 | 2 | 3;
  warnings: string[];
}

export const EMPTY_USAGE_TOTALS: UsageTotals = {
  calls: 0,
  freshInputTokens: 0,
  cachedReadTokens: 0,
  cacheWriteTokens: 0,
  outputTokens: 0,
  reasoningTokens: 0,
  totalTokens: 0,
  costUsd: 0,
  cacheDiscountUsd: 0,
};
