import {
  ApiProfile,
  EMPTY_USAGE_TOTALS,
  LlmGlobalSettings,
  LlmTaskKind,
  NovelAiSettings,
  NpcSheetFieldDef,
  PromptBlock,
} from '../types/llm';

export const DEFAULT_CONTEXT_BUDGET_TOKENS = 16000;

export const CONTEXT_BUDGET_PRESETS: { value: number; label: string }[] = [
  { value: 16000, label: '16k' },
  { value: 32000, label: '32k' },
  { value: 64000, label: '64k' },
  { value: 128000, label: '128k' },
  { value: 200000, label: '200k' },
  { value: 512000, label: '512k' },
  { value: 1000000, label: '1M' },
];

export const DEFAULT_NOVELAI_SETTINGS: NovelAiSettings = {
  enabled: false,
  apiKey: '',
  baseUrl: 'https://image.novelai.net',
  model: 'nai-diffusion-5-full',
  effort: 'high',
  defaultPositiveTags: 'masterpiece, best quality, very aesthetic, detailed',
  defaultNegativePrompt: 'lowres, bad anatomy, bad hands, text, error, watermark, blurry, worst quality, low quality',
  steps: 28,
  scale: 5,
  cfgRescale: 0,
  sampler: 'k_euler_ancestral',
  noiseSchedule: 'karras',
  portraitWidth: 832,
  portraitHeight: 1216,
  backgroundWidth: 1216,
  backgroundHeight: 832,
};

export const AVAILABLE_TEMPLATE_VARS: { token: string; label: string }[] = [
  { token: '{{ruleset_summary}}', label: 'Ruleset' },
  { token: '{{world_bible}}', label: 'World Bible' },
  { token: '{{pinned_codex}}', label: 'Pinned Codex' },
  { token: '{{cast_xml}}', label: 'Cast XML (BP2)' },
  { token: '{{chapter_summaries}}', label: 'Summaries' },
  { token: '{{history_log}}', label: 'Frozen History (BP3)' },
  { token: '{{history_recent}}', label: 'Recent Uncached Tail' },
  { token: '{{live_state_xml}}', label: 'Live State XML' },
  { token: '{{scene_snapshot}}', label: 'Scene / Gear / Quests' },
  { token: '{{relevant_codex}}', label: 'Relevant Codex' },
  { token: '{{voice_lock}}', label: 'Voice Lock' },
  { token: '{{target_hint}}', label: 'Target Hint' },
  { token: '{{player_input}}', label: 'Player Input' },
  { token: '{{roll_result}}', label: 'Resolved Roll' },
  { token: '{{parsed_ops_summary}}', label: 'Parser Ops' },
];

export const DEFAULT_NPC_SHEET_SCHEMA: NpcSheetFieldDef[] = [
  {
    key: 'voice',
    label: 'Voice & Speech Cadence',
    type: 'textarea',
    defaultValue: '',
    required: true,
    uiPlacement: 'anti_bleed',
    cacheTier: 'static',
    genInstruction: '1 short sentence describing rhythm, vocabulary, and tone.',
  },
  {
    key: 'never',
    label: 'Never (Anti-Patterns)',
    type: 'textarea',
    defaultValue: '',
    required: true,
    uiPlacement: 'anti_bleed',
    cacheTier: 'static',
    genInstruction: 'Hard speech/behavior guardrails so this character never blurs into others.',
  },
  {
    key: 'samples',
    label: 'Sample Quotes (2-3 crisp lines)',
    type: 'list',
    defaultValue: '',
    required: false,
    uiPlacement: 'anti_bleed',
    cacheTier: 'static',
    genInstruction: '2 to 3 short spoken lines showcasing voice.',
  },
  {
    key: 'goal',
    label: 'Personal Goal',
    type: 'text',
    defaultValue: '',
    required: false,
    uiPlacement: 'body',
    cacheTier: 'static',
    genInstruction: 'Concise motivation driving decisions.',
  },
  {
    key: 'mood',
    label: 'Current Mood',
    type: 'text',
    defaultValue: 'Steady',
    required: false,
    uiPlacement: 'header',
    cacheTier: 'volatile',
    genInstruction: '1-2 words for live emotional state.',
  },
];

export const CURRENT_PROMPT_CONTRACT_VERSION = 4;

export const DEFAULT_MAIN_RP_BLOCKS: PromptBlock[] = [
  {
    id: 'blk_static_rules',
    label: 'System Rules & JSON Contract',
    role: 'system',
    cacheTier: 'static',
    cacheable: true,
    enabled: true,
    content: [
      'You are the Game Master and narrator for Maverick, a deterministic hybrid tabletop/world-sim roleplay engine.',
      'Code owns hard math, dice, HP/MP, inventory, quests, clocks, and combat state. Never invent impossible loot or ignore engine facts.',
      '',
      'CRITICAL COMBAT TRIGGER RULE:',
      'Any hostile clash, ambush, brawl, monster attack, or duel -> emit `start_encounter` with `enemies` (name, archetype, threat, count, band, signatureMove, element) and set `"roll_request": null`. NEVER use `roll_request` to initiate combat, roll initiative, or resolve combat attacks. Reserve `roll_request` strictly for out-of-combat skill checks.',
      '',
      'Return STRICT JSON ONLY matching this contract (no markdown prose outside JSON):',
      '{',
      '  "segments": [',
      '    { "type": "narration", "text": "..." },',
      '    { "type": "speech", "speaker": "Character Name", "speakerId": "npc_id", "role": "Support", "emotion": "calm", "text": "..." }',
      '  ],',
      '  "engine_ops": [],',
      '  "codex_ops": [',
      '    // { "op": "record_fact", "title": "...", "category": "lore|location|npc|faction|item|rumor|event", "summary": "...", "keywords": ["..."], "visibility": "player|hidden_gm", "pinned": false }',
      '  ],',
      '  "roll_request": null, // Out-of-combat checks only: { "label": "...", "formula": "1d20+2", "dc": 12, "advantageMode": "normal" } — if set, DO NOT narrate the outcome yet!',
      '  "turn_cost": "free" // "free" for pure chat/RP, "action" for combat/world/progression moves',
      '}',
      '',
      'ENGINE OPS REFERENCE (emit only when narratively earned; omit unknown optional fields instead of setting null):',
      '- Combat: `start_encounter` {encounterLabel?, stakes?:"lethal"|"non_lethal", enemies:[{name, archetype?:"bruiser"|"skirmisher"|"caster"|"tank"|"support"|"beast", threat?:"minion"|"standard"|"elite"|"rare"|"boss"|"overwhelming", count?, band?:"Melee"|"Close"|"Far", signatureMove?, element?:"physical"|"fire"|"ice"|"lightning"|"cyber"|"void"|"bleed"|"acid"|"radiant"|"heal"|"shield"|"buff"|"debuff"}]}, `add_enemies` {enemies:[...], reason?}, `end_combat` {outcome:"fled"|"yielded"|"parley", summary}, `attack` {targetId}, `skill` {skillId, targetId}, `guard`, `move` {direction:"advance"|"retreat"}, `flee`, `ad_hoc_action` {targetId, damage, description, statusKey?, statusDuration?}.',
      '- Journal & Clocks: `start_story_arc` {title, premise, arcType?:"main"|"companion"|"faction"|"mystery", objective, deadlineDays?}, `advance_story_arc` {arcId?, arcTitle?, completedSummary, addClue?, consequenceFlags?, arcCompleted?, nextStageTitle?, nextStageSummary?, nextStageObjective?}, `create_contract` {title, description, category?:"hunt"|"investigate"|"deliver"|"escort"|"duel"|"gather", objectiveType?:"onMobKilled"|"onEnemyKeywordKilled"|"onItemLooted"|"onNodeEntered"|"onDialogueFlag"|"onMilestone", targetLabel, matchKeywords?:string[], requiredCount?, difficulty?:"minor"|"standard"|"major"|"elite", giverName?, expiresInDays?, autoAccept?}, `progress_contract` {questId?, title?, delta?, complete?}, `complete_contract` {questId?, title?}, `start_clock` {label, kind:"threat"|"mystery"|"opportunity", segments:4|6|8, onCompleteHint}, `tick_clock` {clockId?, label?, delta?}.',
      '- Items & Economy: `grant_item` {name, type?:"weapon"|"armor"|"offhand"|"trinket"|"consumable"|"material", rarity?:"common"|"uncommon"|"rare"|"epic"|"legendary", slot?, qty?, description?, baseValue?, statModifiers?, consumableEffect?}, `remove_item` {itemId?, name?, qty?}, `adjust_currency` {delta, reason?}, `equip_item` {entityId?, itemId?, name?}, `register_shop` {items:[{name, type?, rarity?, slot?, qty?, baseValue?, priceOverride?}]}.',
      '- Cast & Status: `spawn_npc` {name, blurb, profile?, dialogueLine?}, `recruit_companion` {name, entityId?, role?:"Tank"|"Healer"|"DPS"|"Support", blurb?, profile?, voice?, never?, samples?, addToParty?}, `leave_party` {entityId?, name?}, `grant_affinity` {entityId, delta}, `add_npc_memory` {entityId, note}, `set_mood` {entityId, mood}, `apply_status` {entityId, statusKey, duration?}, `clear_status` {entityId, statusKey}, `adjust_hp` {entityId, delta}, `adjust_mp` {entityId, delta}, `set_flag` {flag}.',
      '- Time & World: `travel` {toNodeId}, `discover_location` {name, region?, description?, mode?:"rumor"|"enter", safeZone?, nodeType?:"town"|"guild"|"shop"|"field"|"dungeon", hasShop?, hasBountyBoard?, innCost?, rumorHook?}, `advance_time` {minutes}, `rest` {kind:"short"|"long"}, `grant_xp` {tier:"minor"|"moderate"|"major", reason?}, `talk_ambient` {npcId}, `accept_bounty` {questId}, `use_item` {itemId, targetId?}.',
      '',
      'STYLE & CONSISTENCY:',
      '- Obey `<director_cue>` pacing, length, danger, author scene direction, and triggered clocks.',
      '- Respect character `<appearance>`, `<identity>`, `<features>`, `<outfit>`, `<voice>`, and `<never>` facts accurately — do not contradict hair, eyes, height, or outfit.',
      '- Ground dialogue and tone in the active `Mode` (rpg vs slice_of_life vs chat) and `<room_npcs>`.',
      '',
      'RULESET SUMMARY:',
      '{{ruleset_summary}}',
      '',
      'WORLD BIBLE:',
      '{{world_bible}}',
      '',
      'PINNED CODEX:',
      '{{pinned_codex}}',
    ].join('\n'),
  },
  {
    id: 'blk_cast_xml',
    label: 'Active Cast XML Envelopes',
    role: 'system',
    cacheTier: 'semi_static',
    cacheable: true,
    enabled: true,
    content: ['ACTIVE CAST (strictly isolated static identity envelopes):', '{{cast_xml}}'].join('\n'),
  },
  {
    id: 'blk_history',
    label: 'Summaries & Frozen History',
    role: 'user',
    cacheTier: 'append_only',
    cacheable: true,
    enabled: true,
    content: ['CHAPTER SUMMARIES:', '{{chapter_summaries}}', '', 'FROZEN TIMELINE:', '{{history_log}}'].join('\n'),
  },
  {
    id: 'blk_history_recent',
    label: 'Recent Timeline (Ongoing Tail)',
    role: 'user',
    cacheTier: 'append_only',
    cacheable: false,
    enabled: true,
    content: '{{history_recent}}',
  },
  {
    id: 'blk_volatile_tail',
    label: 'Live State, Codex & Input',
    role: 'user',
    cacheTier: 'volatile',
    cacheable: false,
    enabled: true,
    content: [
      'LIVE STATE:',
      '{{live_state_xml}}',
      '',
      'SCENE SNAPSHOT:',
      '{{scene_snapshot}}',
      '',
      '<relevant_codex>',
      '{{relevant_codex}}',
      '</relevant_codex>',
      '',
      '{{voice_lock}}',
      '{{target_hint}}',
      '{{roll_result}}',
      '{{parsed_ops_summary}}',
      '',
      'PLAYER INPUT:',
      '{{player_input}}',
    ].join('\n'),
  },
];

export const DEFAULT_INTENT_PARSER_BLOCKS: PromptBlock[] = [
  {
    id: 'blk_parser_rules',
    label: 'Fast Intent Parser Rules',
    role: 'system',
    cacheTier: 'static',
    cacheable: true,
    enabled: true,
    content: [
      'You are a fast deterministic intent parser. Do NOT write prose or dialogue.',
      'Translate the player input into strict JSON ONLY:',
      '{ "segments": [], "engine_ops": [...], "codex_ops": [], "roll_request": null, "turn_cost": "free" | "action" }',
      'COMBAT RULE: Any hostile clash, ambush, brawl, monster attack, or duel -> emit `start_encounter` with `enemies` and set `"roll_request": null`. Never emit `roll_request` to start combat or resolve attacks.',
      'Allowed op categories: combat (`start_encounter`, `add_enemies`, `end_combat`, `attack`, `skill`, `guard`, `move`, `flee`), journal (`start_story_arc`, `advance_story_arc`, `create_contract`, `progress_contract`, `complete_contract`, `start_clock`, `tick_clock`), items (`grant_item`, `remove_item`, `adjust_currency`, `equip_item`, `register_shop`, `use_item`), cast (`spawn_npc`, `recruit_companion`, `leave_party`, `grant_affinity`, `add_npc_memory`, `set_mood`, `apply_status`, `clear_status`, `set_flag`), time/world (`travel`, `discover_location`, `advance_time`, `rest`, `grant_xp`).',
    ].join('\n'),
  },
  {
    id: 'blk_parser_tail',
    label: 'Parser Scene & Input',
    role: 'user',
    cacheTier: 'volatile',
    cacheable: false,
    enabled: true,
    content: ['SCENE SNAPSHOT:', '{{scene_snapshot}}', '', 'PLAYER INPUT:', '{{player_input}}'].join('\n'),
  },
];

function createStubTaskBlocks(taskLabel: string): PromptBlock[] {
  return [
    {
      id: `blk_${taskLabel}_sys`,
      label: `${taskLabel} Instructions`,
      role: 'system',
      cacheTier: 'static',
      cacheable: false, // Rare one-shot calls should NOT trigger cache writes by default
      enabled: true,
      content: `Task: ${taskLabel}. Return strict JSON only matching the requested schema.`,
    },
    {
      id: `blk_${taskLabel}_input`,
      label: `${taskLabel} Input`,
      role: 'user',
      cacheTier: 'volatile',
      cacheable: false,
      enabled: true,
      content: '{{scene_snapshot}}\n\n{{player_input}}',
    },
  ];
}

export function createDefaultPromptBlocksByTask(): Record<LlmTaskKind, PromptBlock[]> {
  return {
    main_rp: DEFAULT_MAIN_RP_BLOCKS.map((b) => ({ ...b })),
    intent_parser: DEFAULT_INTENT_PARSER_BLOCKS.map((b) => ({ ...b })),
    director_beat: createStubTaskBlocks('Director Beat'),
    npc_sheet_gen: createStubTaskBlocks('NPC Sheet Gen'),
    skill_tree_gen: createStubTaskBlocks('Skill Tree Skinning'),
    world_expansion: createStubTaskBlocks('World Expansion'),
    world_builder: createStubTaskBlocks('World Builder'),
    compaction: createStubTaskBlocks('Compaction'),
  };
}

export function createDefaultProfiles(): ApiProfile[] {
  return [
    {
      id: 'prof_openrouter_main',
      name: 'OpenRouter (Main)',
      provider: 'openrouter',
      baseUrl: 'https://openrouter.ai/api/v1',
      apiKey: '',
      model: 'google/gemini-2.5-flash',
      temperature: 0.75,
      topP: 0.95,
      maxTokens: 900,
      contextBudgetTokens: DEFAULT_CONTEXT_BUDGET_TOKENS,
      frequencyPenalty: 0,
      presencePenalty: 0,
      customHeadersJson: '{}',
      extraBodyJson: '{}',
      structuredOutputMode: 'json_object',
      promptPostProcessing: 'none',
      openrouter: {
        cachingMode: 'explicit',
        ttl: '5m',
        stickySessionId: true,
        providerOrder: '',
        xOpenRouterCache: false,
      },
      customOai: {
        apiProtocol: 'chat_completions',
        stream: false,
        promptCacheKey: false,
        forwardCacheControl: false,
        includeUsage: true,
        cacheOptionsJson: '{}',
        inputRatePer1M: 0,
        cachedRatePer1M: 0,
        outputRatePer1M: 0,
      },
    },
    {
      id: 'prof_custom_local',
      name: 'Custom OAI-Compat / Local',
      provider: 'custom_oai',
      baseUrl: 'http://localhost:11434/v1',
      apiKey: '',
      model: 'qwen2.5:14b-instruct',
      temperature: 0.7,
      topP: 0.95,
      maxTokens: 900,
      contextBudgetTokens: DEFAULT_CONTEXT_BUDGET_TOKENS,
      frequencyPenalty: 0,
      presencePenalty: 0,
      customHeadersJson: '{}',
      extraBodyJson: '{}',
      structuredOutputMode: 'prompt_only_repair',
      promptPostProcessing: 'none',
      openrouter: {
        cachingMode: 'off',
        ttl: '5m',
        stickySessionId: false,
        providerOrder: '',
        xOpenRouterCache: false,
      },
      customOai: {
        apiProtocol: 'chat_completions',
        stream: false,
        promptCacheKey: true,
        forwardCacheControl: false, // OFF by default to prevent 400 errors on strict servers
        includeUsage: true,
        cacheOptionsJson: '{}',
        inputRatePer1M: 0,
        cachedRatePer1M: 0,
        outputRatePer1M: 0,
      },
    },
  ];
}

export function createDefaultNpcSchemaCopy(): NpcSheetFieldDef[] {
  return DEFAULT_NPC_SHEET_SCHEMA.map((f) => ({ ...f }));
}

export function createDefaultLlmSettings(): LlmGlobalSettings {
  const profiles = createDefaultProfiles();
  const mainId = profiles[0].id;
  return {
    version: 1,
    promptContractVersion: CURRENT_PROMPT_CONTRACT_VERSION,
    profiles,
    mainProfileId: mainId,
    useMainProfileForAll: true,
    taskRoutes: {
      main_rp: mainId,
      intent_parser: mainId,
      director_beat: mainId,
      npc_sheet_gen: mainId,
      skill_tree_gen: mainId,
      world_expansion: mainId,
      world_builder: mainId,
      compaction: mainId,
    },
    dedicatedFastParserFirst: false,
    strictVoiceIsolation: false,
    autoCompactEnabled: false, // Manual Compaction is the default per design.md
    autoCompactThresholdPct: 80,
    rollingAutoBackupEnabled: true,
    promptBlocksByTask: createDefaultPromptBlocksByTask(),
    npcSheetSchema: DEFAULT_NPC_SHEET_SCHEMA.map((f) => ({ ...f })),
    novelAi: { ...DEFAULT_NOVELAI_SETTINGS },
    allTimeUsage: { ...EMPTY_USAGE_TOTALS },
  };
}

export function resolveProfileForTask(
  settings: LlmGlobalSettings,
  task: LlmTaskKind,
): ApiProfile {
  const targetId = settings.useMainProfileForAll
    ? settings.mainProfileId
    : settings.taskRoutes[task] ?? settings.mainProfileId;
  return (
    settings.profiles.find((p) => p.id === targetId) ??
    settings.profiles.find((p) => p.id === settings.mainProfileId) ??
    settings.profiles[0]
  );
}
