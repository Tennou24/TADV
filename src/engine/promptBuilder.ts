import { Entity, GameStateSnapshot, WorldPack } from '../types/game';
import {
  ApiProfile,
  BlockTelemetry,
  LlmGlobalSettings,
  LlmTaskKind,
  NpcSheetFieldDef,
  PrefixHashDiff,
  PromptBlock,
} from '../types/llm';
import { Ruleset } from '../types/ruleset';
import { matchRelevantCodex } from './codex';
import { getSkillDef } from './combat';
import { getItemDef } from './stats';
import { findWorldNode, getAllWorldNodes } from './worldNodes';

export interface BuiltMessageContentPart {
  type: 'text';
  text: string;
  cache_control?: { type: 'ephemeral'; ttl?: '1h' };
}

export interface BuiltChatMessage {
  role: 'system' | 'user';
  content: string | BuiltMessageContentPart[];
}

export interface BuiltPromptResult {
  messages: BuiltChatMessage[];
  blockBreakdown: BlockTelemetry[];
  prefixDiffs: PrefixHashDiff[];
  totalEstTokens: number;
  cacheableEstTokens: number;
  hasExplicitCacheBreakpoints: boolean;
  useAutoCache: boolean;
}

export const HISTORY_CHUNK_TARGET_TOKENS = 600;
export const MAX_EXPLICIT_CACHE_BREAKPOINTS = 4;

const RARE_ONE_SHOT_TASKS = new Set<LlmTaskKind>([
  'director_beat',
  'npc_sheet_gen',
  'world_expansion',
  'world_builder',
]);

export function isAnthropicModel(modelId: string): boolean {
  const m = modelId.trim();
  return /^anthropic\//i.test(m) || /(^|\/)claude/i.test(m);
}

export function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

export function estimateTokens(text: string): number {
  return Math.max(0, Math.ceil(text.length / 4));
}

/** Deterministic FNV-1a 32-bit hex hash for cache prefix-miss diagnostics. */
export function simpleHash(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function renderPromptTemplate(template: string, vars: Record<string, string>): string {
  return template.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_match, key: string) => {
    return key in vars ? vars[key] : '';
  });
}

function getEntityFieldValue(entity: Entity, key: string, defaultVal: string): string {
  if (key === 'voice') return entity.voice ?? entity.customFields?.voice ?? defaultVal;
  if (key === 'never') return entity.never ?? entity.customFields?.never ?? defaultVal;
  if (key === 'mood') return entity.mood ?? entity.customFields?.mood ?? defaultVal;
  if (key === 'samples') {
    if (entity.samples && entity.samples.length > 0) return entity.samples.join(' | ');
    return entity.customFields?.samples ?? defaultVal;
  }
  return entity.customFields?.[key] ?? defaultVal;
}

/**
 * Builds strictly isolated static `<character>` XML envelopes sorted deterministically by `entity_id`.
 * Only includes characters in `entities` (active scene cast — or 1 NPC under Strict Voice Isolation).
 */
export function buildCharacterStaticXml(
  entities: Entity[],
  schema: NpcSheetFieldDef[],
): string {
  const sorted = [...entities].sort((a, b) => a.id.localeCompare(b.id));
  const staticFields = schema.filter((f) => f.cacheTier === 'static');

  return sorted
    .map((ent) => {
      const lines: string[] = [
        `<character id="${escapeXml(ent.id)}" name="${escapeXml(ent.name)}" role="${escapeXml(ent.role)}">`,
        `  <blurb>${escapeXml(ent.blurb)}</blurb>`,
      ];
      if (ent.race) lines.push(`  <race>${escapeXml(ent.race)}</race>`);
      if (ent.className) lines.push(`  <class>${escapeXml(ent.className)}</class>`);
      if (ent.age) lines.push(`  <age>${escapeXml(ent.age)}</age>`);
      if (ent.pronouns) lines.push(`  <pronouns>${escapeXml(ent.pronouns)}</pronouns>`);
      if (ent.appearance) lines.push(`  <appearance>${escapeXml(ent.appearance)}</appearance>`);
      if (ent.background) lines.push(`  <background>${escapeXml(ent.background)}</background>`);
      for (const field of staticFields) {
        const val = getEntityFieldValue(ent, field.key, field.defaultValue).trim();
        if (!val) continue;
        lines.push(`  <${field.key}>${escapeXml(val)}</${field.key}>`);
      }
      lines.push('</character>');
      return lines.join('\n');
    })
    .join('\n');
}

/**
 * Builds volatile `<state>` XML tags paired by entity ID so static identity stays cached in BP2.
 * Filters NPC memory notes to the current room only (location-scoped).
 */
export function buildCharacterStateXml(
  entities: Entity[],
  schema: NpcSheetFieldDef[],
  currentNodeId: string,
): string {
  const sorted = [...entities].sort((a, b) => a.id.localeCompare(b.id));
  const volatileFields = schema.filter((f) => f.cacheTier === 'volatile');

  return sorted
    .map((ent) => {
      const statuses = ent.statuses.map((s) => `${s.label}(${s.remaining})`).join(', ') || 'none';
      const localMemories = (ent.memoryNotes ?? [])
        .filter((m) => m.nodeId === currentNodeId)
        .slice(-5)
        .map((m) => m.text);
      const attrs = [
        `id="${escapeXml(ent.id)}"`,
        `hp="${ent.pools.hp}/${ent.derived.max_hp ?? 1}"`,
        `mp="${ent.pools.mp}/${ent.derived.max_mp ?? 0}"`,
        ent.affinity !== undefined ? `affinity="${ent.affinity}"` : null,
        ent.downed ? 'downed="true"' : null,
      ]
        .filter(Boolean)
        .join(' ');
      const lines: string[] = [`<state ${attrs}>`, `  <statuses>${escapeXml(statuses)}</statuses>`];
      for (const field of volatileFields) {
        const val = getEntityFieldValue(ent, field.key, field.defaultValue).trim();
        if (val) lines.push(`  <${field.key}>${escapeXml(val)}</${field.key}>`);
      }
      if (localMemories.length > 0) {
        lines.push(`  <memory_notes>${escapeXml(localMemories.join(' ; '))}</memory_notes>`);
      }
      lines.push('</state>');
      return lines.join('\n');
    })
    .join('\n');
}

export function buildVoiceLock(entities: Entity[]): string {
  const voiced = [...entities]
    .sort((a, b) => a.id.localeCompare(b.id))
    .filter((e) => (e.voice ?? e.customFields?.voice)?.trim())
    .map((e) => {
      const shortVoice = (e.voice ?? e.customFields?.voice ?? '').trim().slice(0, 60);
      return `${e.name}: ${shortVoice}`;
    });
  if (voiced.length === 0) return '';
  return `VOICE LOCK — ${voiced.join(' | ')}`;
}

function buildRulesetSummary(ruleset: Ruleset): string {
  const attrs = ruleset.attributes.map((a) => a.shortLabel).join('/');
  const slots = ruleset.equipmentSlots.map((s) => s.label).join(', ');
  const statuses = ruleset.statusEffects.map((s) => s.key).join(', ');
  return [
    `${ruleset.name} (${ruleset.genre})`,
    `Attrs: ${attrs} | Slots: ${slots} | Bands: ${ruleset.rangeBands.join(' / ')}`,
    `Statuses: ${statuses}`,
    `Ad-hoc bounds: max ${ruleset.safetyBounds.maxAdHocDamagePerLevel}/lvl dmg, max ${ruleset.safetyBounds.maxAdHocStatusDuration}t status`,
  ].join('\n');
}

function buildWorldBibleText(state: GameStateSnapshot, pack: WorldPack): string {
  const cfg = state.worldConfig;
  if (!cfg) return `${pack.name} — ${pack.description}`;
  const parts: string[] = [
    `${state.campaignName} (${cfg.genre}${cfg.tone ? ` · ${cfg.tone}` : ''})`,
    cfg.worldBible || pack.description,
  ];
  if (cfg.races.length > 0) {
    parts.push(`Playable Origins/Races: ${cfg.races.map((r) => `${r.name}${r.description ? ` (${r.description})` : ''}`).join('; ')}`);
  }
  if (cfg.classes.length > 0) {
    parts.push(`Classes/Archetypes: ${cfg.classes.map((c) => `${c.name} [${c.role}]${c.description ? ` (${c.description})` : ''}`).join('; ')}`);
  }
  return parts.filter(Boolean).join('\n');
}

function buildSceneSnapshot(state: GameStateSnapshot, pack: WorldPack, ruleset?: Ruleset): string {
  const node = findWorldNode(pack, state, state.currentNodeId);
  const exits = node?.exits.map((e) => `${e.label} (id: ${e.toNodeId}, ${e.travelMinutes}m${e.uncharted ? ', uncharted' : ''})`).join('; ') ?? 'none';
  const npcs = node?.ambientNpcs.map((n) => `${n.name} (id: ${n.id})`).join('; ') ?? 'none';
  const inv = state.inventory
    .map((i) => `${getItemDef(pack, i.itemId)?.name ?? i.itemId} x${i.qty} (id: ${i.itemId})`)
    .join(', ') || 'empty';
  const quests = state.bounties
    .filter((q) => q.status === 'active' || q.status === 'completed' || q.status === 'available')
    .slice(0, 6)
    .map((q) => `[${q.status}] ${q.title} (${q.id}) ${q.progress}/${q.requiredCount}`)
    .join('; ') || 'none';
  const arcs = (state.storyArcs ?? [])
    .filter((a) => a.status === 'active' && a.currentStage)
    .map((a) => `[ARC: ${a.title}] Stage: ${a.currentStage!.title} — Objective: ${a.currentStage!.objective}`)
    .join('; ') || 'none';
  const player = state.partyIds.map((id) => state.entities[id]).find((e) => e?.isPlayer);
  const skills = player?.skillIds
    .map((sid) => {
      const s = getSkillDef(pack, sid);
      return s ? `${s.name} (id: ${s.id}, ${s.mpCost}MP)` : sid;
    })
    .join(', ') ?? '';

  const combatLine = state.combat?.active
    ? `COMBAT ACTIVE R${state.combat.round}: ${state.combat.encounterLabel} | Enemies: ${Object.values(
        state.combat.enemies,
      )
        .filter((e) => !e.dead)
        .map((e) => `${e.name} (id: ${e.id}, HP ${e.pools.hp}/${e.derived.max_hp})`)
        .join(', ')}`
    : 'Out of combat.';

  const knownPlaces = getAllWorldNodes(pack, state)
    .slice(0, 12)
    .map((n) => n.name)
    .join(', ');
  const currShort = ruleset?.currencies[0]?.shortLabel ?? 'g';
  return [
    `Clock: Day ${state.clock.day} ${String(state.clock.hour).padStart(2, '0')}:${String(state.clock.minute).padStart(2, '0')} | Funds: ${state.currencies.gold ?? 0}${currShort}`,
    `Location: ${node?.name ?? state.currentNodeId} (id: ${state.currentNodeId}) — ${node?.description ?? ''}`,
    `Exits: ${exits}`,
    knownPlaces ? `Known map locations: ${knownPlaces}` : '',
    `NPCs in room: ${npcs}`,
    `Inventory: ${inv}`,
    `Player skills: ${skills}`,
    `Bounties: ${quests}`,
    `Story Arcs: ${arcs}`,
    combatLine,
  ]
    .filter(Boolean)
    .join('\n');
}

function formatFeedLine(entry: GameStateSnapshot['feed'][number]): string {
  if (entry.speaker) {
    return `[${entry.speaker.name}${entry.speaker.emotion ? `/${entry.speaker.emotion}` : ''}]: ${entry.text}`;
  }
  return `[${entry.kind}] ${entry.text}`;
}

/**
 * Splits append-only feed history into immutable frozen chunks plus one ongoing uncached tail.
 * Greedy forward-fill guarantees that once a chunk hits `chunkTargetTokens`, its exact text
 * stays byte-for-byte frozen on every subsequent turn (until manual compaction runs).
 */
export function buildHistoryChunks(
  state: GameStateSnapshot,
  chunkTargetTokens = HISTORY_CHUNK_TARGET_TOKENS,
): { frozenChunks: string[]; recentChunk: string } {
  const frozenChunks: string[] = [];
  let currentLines: string[] = [];
  let currentTokens = 0;

  for (const entry of state.feed) {
    const line = formatFeedLine(entry);
    currentLines.push(line);
    currentTokens += estimateTokens(line) + 1;
    if (currentTokens >= chunkTargetTokens) {
      frozenChunks.push(currentLines.join('\n'));
      currentLines = [];
      currentTokens = 0;
    }
  }

  return {
    frozenChunks,
    recentChunk: currentLines.join('\n'),
  };
}

function shouldAttachExplicitCacheControl(
  profile: ApiProfile,
  task: LlmTaskKind,
  block: PromptBlock,
): boolean {
  if (!block.cacheable) return false;
  if (RARE_ONE_SHOT_TASKS.has(task)) return false;
  if (profile.provider === 'openrouter') {
    return profile.openrouter.cachingMode === 'explicit';
  }
  return profile.customOai.forwardCacheControl;
}

function buildCacheControl(profile: ApiProfile): { type: 'ephemeral'; ttl?: '1h' } {
  if (
    profile.provider === 'openrouter' &&
    profile.openrouter.ttl === '1h' &&
    isAnthropicModel(profile.model)
  ) {
    return { type: 'ephemeral', ttl: '1h' };
  }
  return { type: 'ephemeral' };
}

function stripEmptyLabeledSection(text: string, labelPattern: RegExp): string {
  const lines = text.split('\n');
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (labelPattern.test(lines[i])) {
      let j = i + 1;
      while (j < lines.length && lines[j].trim() === '') j++;
      if (j >= lines.length || /^[A-Z][A-Z0-9 /()_-]+:\s*$/.test(lines[j])) {
        i = j - 1;
        continue;
      }
    }
    out.push(lines[i]);
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

function isStrictHashPrefix(prev?: string[], next?: string[]): boolean {
  if (!prev || !next || prev.length === 0 || next.length <= prev.length) return false;
  return prev.every((h, idx) => next[idx] === h);
}

export function computePrefixDiffs(
  prevBlocks: BlockTelemetry[] | undefined,
  nextBlocks: BlockTelemetry[],
): PrefixHashDiff[] {
  const prevMap = new Map<string, BlockTelemetry>();
  for (const b of prevBlocks ?? []) prevMap.set(b.id, b);

  let prefixBroken = false;
  return nextBlocks.map((b) => {
    const prev = prevMap.get(b.id);
    const localChanged = prev ? prev.hash !== b.hash : false;
    const appended = Boolean(
      prev && localChanged && isStrictHashPrefix(prev.chunkHashes, b.chunkHashes),
    );
    if (localChanged && !appended) prefixBroken = true;
    return {
      blockId: b.id,
      label: b.label,
      tier: b.tier,
      changed: Boolean(prev && ((localChanged && !appended) || prefixBroken)),
      appended,
      prevHash: prev?.hash,
      nextHash: b.hash,
      estTokens: b.estTokens,
    };
  });
}

export function buildCacheFirstMessages(options: {
  task: LlmTaskKind;
  state: GameStateSnapshot;
  ruleset: Ruleset;
  pack: WorldPack;
  settings: LlmGlobalSettings;
  profile: ApiProfile;
  userMessage: string;
  targetId: string;
  rollResultText?: string;
  parsedOpsSummary?: string;
  strictSingleEntityId?: string;
  previousBlocks?: BlockTelemetry[];
}): BuiltPromptResult {
  const {
    task,
    state,
    ruleset,
    pack,
    settings,
    profile,
    userMessage,
    targetId,
    rollResultText,
    parsedOpsSummary,
    strictSingleEntityId,
    previousBlocks,
  } = options;

  const activeParty = state.partyIds
    .map((id) => state.entities[id])
    .filter((e): e is Entity => Boolean(e));

  const castEntities = strictSingleEntityId
    ? activeParty.filter((e) => e.id === strictSingleEntityId)
    : activeParty;

  const node = findWorldNode(pack, state, state.currentNodeId);
  const recentFeedText = state.feed
    .slice(-3)
    .map((f) => f.text)
    .join(' ');
  const activeEntityIds = [
    ...castEntities.map((e) => e.id),
    ...(node?.ambientNpcs.map((a) => a.id) ?? []),
  ];
  const matchedCodex = matchRelevantCodex(state.codex ?? [], {
    activeEntityIds,
    recentText: `${node?.name ?? ''} ${recentFeedText} ${userMessage}`,
    includeHiddenGm: true,
  });

  const targetEntity = state.entities[targetId];
  const targetAmbient = node?.ambientNpcs.find((a) => a.id === targetId);
  const targetHint =
    targetId === 'party'
      ? 'TARGETING: Addressed to the active party.'
      : targetEntity
        ? `TARGETING: Directly addressing ${targetEntity.name} (${targetEntity.id}).`
        : targetAmbient
          ? `TARGETING: Directly addressing ${targetAmbient.name} (${targetAmbient.id}).`
          : 'TARGETING: All present.';

  const historyChunks = buildHistoryChunks(state);
  const chapterSummariesText = (state.chapterSummaries ?? [])
    .map((s, i) => `Ch ${i + 1}: ${s}`)
    .join('\n');

  const vars: Record<string, string> = {
    ruleset_summary: buildRulesetSummary(ruleset),
    world_bible: buildWorldBibleText(state, pack),
    pinned_codex:
      matchedCodex.pinned.map((c) => `- ${c.title}: ${c.summary}`).join('\n') || '(none)',
    cast_xml: buildCharacterStaticXml(castEntities, settings.npcSheetSchema),
    chapter_summaries: chapterSummariesText,
    history_log: historyChunks.frozenChunks.join('\n'),
    history_recent: historyChunks.recentChunk,
    live_state_xml: buildCharacterStateXml(
      castEntities,
      settings.npcSheetSchema,
      state.currentNodeId,
    ),
    scene_snapshot: buildSceneSnapshot(state, pack, ruleset),
    relevant_codex:
      matchedCodex.relevant.map((c) => `- ${c.title} [${c.category}]: ${c.summary}`).join('\n') ||
      '(none matched)',
    voice_lock: buildVoiceLock(castEntities),
    target_hint: targetHint,
    player_input: userMessage,
    roll_result: rollResultText ? `IMMUTABLE RESOLVED DICE ROLL: ${rollResultText}` : '',
    parsed_ops_summary: parsedOpsSummary ? `EXECUTED ENGINE OPS: ${parsedOpsSummary}` : '',
  };

  const blocks = (settings.promptBlocksByTask[task] ?? []).filter((b) => b.enabled);
  const hasHistoryRecentVar = blocks.some((b) => /\{\{\s*history_recent\s*\}\}/.test(b.content));
  const useAutoCache =
    profile.provider === 'openrouter' &&
    profile.openrouter.cachingMode === 'auto' &&
    !RARE_ONE_SHOT_TASKS.has(task);

  const messages: BuiltChatMessage[] = [];
  const blockBreakdown: BlockTelemetry[] = [];
  let explicitBreakpointsUsed = 0;
  let lastBreakpointBlockIndex = -1;

  for (const block of blocks) {
    const containsHistoryLog = /\{\{\s*history_log\s*\}\}/.test(block.content);
    const containsHistoryRecent = /\{\{\s*history_recent\s*\}\}/.test(block.content);
    const containsChapterSummaries = /\{\{\s*chapter_summaries\s*\}\}/.test(block.content);
    const useCacheControl = shouldAttachExplicitCacheControl(profile, task, block);

    if (containsHistoryLog) {
      const [beforeLogRaw, afterLogRaw = ''] = block.content.split(/\{\{\s*history_log\s*\}\}/);
      let prefixText = renderPromptTemplate(beforeLogRaw, vars).trim();
      const suffixText = renderPromptTemplate(afterLogRaw, vars).trim();
      if (containsChapterSummaries && !chapterSummariesText.trim()) {
        prefixText = stripEmptyLabeledSection(prefixText, /^\s*CHAPTER SUMMARIES:\s*$/i);
      }

      const emitLegacyRecent = !hasHistoryRecentVar && historyChunks.recentChunk.trim().length > 0;
      const legacyRecentText = emitLegacyRecent ? historyChunks.recentChunk.trim() : '';

      // If no frozen chunk exists yet, keep the timeline heading anchored above the ongoing tail
      // so the very first chunk rollover does not insert or shift a heading mid-stream.
      if (historyChunks.frozenChunks.length === 0 && !legacyRecentText) {
        prefixText = stripEmptyLabeledSection(prefixText, /^\s*(?:FROZEN|RECENT)\s+TIMELINE:\s*$/i);
      }

      const frozenParts: string[] = [];
      if (historyChunks.frozenChunks.length > 0) {
        frozenParts.push(
          prefixText ? `${prefixText}\n${historyChunks.frozenChunks[0]}` : historyChunks.frozenChunks[0],
        );
        for (let i = 1; i < historyChunks.frozenChunks.length; i++) {
          frozenParts.push(historyChunks.frozenChunks[i]);
        }
      } else if (prefixText) {
        frozenParts.push(prefixText);
      }

      const frozenCombined = [...frozenParts, suffixText].filter(Boolean).join('\n');
      if (!frozenCombined && !legacyRecentText) continue;

      let blockUsedBreakpoint = false;
      const bpRoom = useCacheControl ? MAX_EXPLICIT_CACHE_BREAKPOINTS - explicitBreakpointsUsed : 0;

      if (frozenCombined && bpRoom > 0) {
        const cc = buildCacheControl(profile);
        const parts: BuiltMessageContentPart[] = frozenParts.map((text) => ({ type: 'text', text }));
        if (suffixText) {
          parts.push({ type: 'text', text: suffixText });
        }
        const lastFrozenIdx = parts.length - 1;
        // Spend up to 2 breakpoints inside frozen history when room allows (stays <= 4 total)
        // so Anthropic retains a cache hit on the previous chunk during rollover turns.
        if (bpRoom >= 2 && frozenChunksHasRolloverPair(historyChunks.frozenChunks.length, suffixText)) {
          parts[lastFrozenIdx - 1].cache_control = { ...cc };
          explicitBreakpointsUsed += 1;
        }
        parts[lastFrozenIdx].cache_control = { ...cc };
        explicitBreakpointsUsed += 1;
        blockUsedBreakpoint = true;

        if (legacyRecentText) {
          parts.push({ type: 'text', text: legacyRecentText });
        }
        messages.push({ role: block.role, content: parts });
      } else {
        const merged = [frozenCombined, legacyRecentText].filter(Boolean).join('\n');
        messages.push({ role: block.role, content: merged });
      }

      if (frozenCombined) {
        blockBreakdown.push({
          id: block.id,
          label: block.label,
          tier: block.cacheTier,
          cacheable: blockUsedBreakpoint,
          estTokens: estimateTokens(frozenCombined),
          hash: simpleHash(frozenCombined),
          chunkHashes: frozenParts.map(simpleHash),
        });
        if (blockUsedBreakpoint) {
          lastBreakpointBlockIndex = blockBreakdown.length - 1;
        }
      }

      if (emitLegacyRecent) {
        blockBreakdown.push({
          id: 'blk_history_recent',
          label: 'Recent Timeline (Ongoing Tail)',
          tier: 'append_only',
          cacheable: false,
          estTokens: estimateTokens(legacyRecentText),
          hash: simpleHash(legacyRecentText),
        });
      }
      continue;
    }

    let rendered = renderPromptTemplate(block.content, vars).trim();
    if (containsHistoryRecent && !historyChunks.recentChunk.trim()) {
      rendered = stripEmptyLabeledSection(rendered, /^\s*RECENT TIMELINE:\s*$/i);
    }
    if (containsChapterSummaries && !chapterSummariesText.trim()) {
      rendered = stripEmptyLabeledSection(rendered, /^\s*CHAPTER SUMMARIES:\s*$/i);
    }
    if (!rendered) continue;

    const estTokens = estimateTokens(rendered);
    const hash = simpleHash(rendered);
    const attachBp = useCacheControl && explicitBreakpointsUsed < MAX_EXPLICIT_CACHE_BREAKPOINTS;

    blockBreakdown.push({
      id: block.id,
      label: block.label,
      tier: block.cacheTier,
      cacheable: attachBp,
      estTokens,
      hash,
    });

    // When explicit breakpoints are off (implicit caching), merge a bare ongoing history tail
    // into the preceding user history message with '\n' so chunk rollovers never shift a message boundary.
    const prevMsg = messages[messages.length - 1];
    const prevBlk = blockBreakdown.length >= 2 ? blockBreakdown[blockBreakdown.length - 2] : undefined;
    if (
      containsHistoryRecent &&
      !attachBp &&
      prevMsg &&
      prevMsg.role === block.role &&
      typeof prevMsg.content === 'string' &&
      prevBlk &&
      prevBlk.tier === 'append_only' &&
      !prevBlk.cacheable
    ) {
      prevMsg.content = `${prevMsg.content}\n${rendered}`;
      continue;
    }

    if (attachBp) {
      explicitBreakpointsUsed += 1;
      lastBreakpointBlockIndex = blockBreakdown.length - 1;
      const part: BuiltMessageContentPart = {
        type: 'text',
        text: rendered,
        cache_control: buildCacheControl(profile),
      };
      messages.push({ role: block.role, content: [part] });
    } else {
      messages.push({ role: block.role, content: rendered });
    }
  }

  const totalEstTokens = blockBreakdown.reduce((sum, b) => sum + b.estTokens, 0);
  const cacheableEstTokens =
    lastBreakpointBlockIndex >= 0
      ? blockBreakdown
          .slice(0, lastBreakpointBlockIndex + 1)
          .reduce((sum, b) => sum + b.estTokens, 0)
      : 0;
  const prefixDiffs = computePrefixDiffs(previousBlocks, blockBreakdown);

  return {
    messages,
    blockBreakdown,
    prefixDiffs,
    totalEstTokens,
    cacheableEstTokens,
    hasExplicitCacheBreakpoints: explicitBreakpointsUsed > 0,
    useAutoCache,
  };
}

function frozenChunksHasRolloverPair(frozenChunkCount: number, suffixText: string): boolean {
  return frozenChunkCount >= 2 && !suffixText;
}
