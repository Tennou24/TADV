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
  | 'world_expansion'
  | 'world_builder'
  | 'compaction';

export const LLM_TASK_LABELS: Record<LlmTaskKind, string> = {
  main_rp: 'Main RP / Narrator',
  intent_parser: 'Intent Parser',
  director_beat: 'Director Beat',
  npc_sheet_gen: 'NPC Sheet Gen',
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
      ambientNpcs?: { name: string; blurb: string; dialogueLine?: string }[];
    }
  | { op: 'start_encounter'; mobIds?: string[] }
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
  | { op: 'adjust_mp'; entityId: string; delta: number };

export interface ParsedTurnEnvelope {
  segments: LlmSegment[];
  engine_ops: LlmEngineOp[];
  codex_ops: LlmCodexOp[];
  roll_request?: LlmRollRequest;
  turn_cost: 'free' | 'action';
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
