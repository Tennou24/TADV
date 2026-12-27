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
  hasExplicitCacheBreakpoints: boolean;
}

const RARE_ONE_SHOT_TASKS = new Set<LlmTaskKind>([
  'director_beat',
  'npc_sheet_gen',
  'world_expansion',
  'world_builder',
]);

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

function buildHistoryLog(state: GameStateSnapshot, maxLines = 24): string {
  const slice = state.feed.slice(-maxLines);
  return slice
    .map((entry) => {
      if (entry.speaker) {
        return `[${entry.speaker.name}${entry.speaker.emotion ? `/${entry.speaker.emotion}` : ''}]: ${entry.text}`;
      }
      return `[${entry.kind}] ${entry.text}`;
    })
    .join('\n');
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
    if (localChanged) prefixBroken = true;
    return {
      blockId: b.id,
      label: b.label,
      tier: b.tier,
      changed: Boolean(prev && (localChanged || prefixBroken)),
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

  const vars: Record<string, string> = {
    ruleset_summary: buildRulesetSummary(ruleset),
    world_bible: buildWorldBibleText(state, pack),
    pinned_codex:
      matchedCodex.pinned.map((c) => `- ${c.title}: ${c.summary}`).join('\n') || '(none)',
    cast_xml: buildCharacterStaticXml(castEntities, settings.npcSheetSchema),
    chapter_summaries:
      (state.chapterSummaries ?? []).map((s, i) => `Ch ${i + 1}: ${s}`).join('\n') || '(none yet)',
    history_log: buildHistoryLog(state),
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
  const messages: BuiltChatMessage[] = [];
  const blockBreakdown: BlockTelemetry[] = [];
  let hasExplicitCacheBreakpoints = false;

  for (const block of blocks) {
    const rendered = renderPromptTemplate(block.content, vars).trim();
    if (!rendered) continue;
    const estTokens = estimateTokens(rendered);
    const hash = simpleHash(rendered);
    const useCacheControl = shouldAttachExplicitCacheControl(profile, task, block);
    if (useCacheControl) hasExplicitCacheBreakpoints = true;

    blockBreakdown.push({
      id: block.id,
      label: block.label,
      tier: block.cacheTier,
      cacheable: useCacheControl,
      estTokens,
      hash,
    });

    if (useCacheControl) {
      const part: BuiltMessageContentPart = {
        type: 'text',
        text: rendered,
        cache_control:
          profile.provider === 'openrouter' && profile.openrouter.ttl === '1h'
            ? { type: 'ephemeral', ttl: '1h' }
            : { type: 'ephemeral' },
      };
      messages.push({ role: block.role, content: [part] });
    } else {
      messages.push({ role: block.role, content: rendered });
    }
  }

  const totalEstTokens = blockBreakdown.reduce((sum, b) => sum + b.estTokens, 0);
  const prefixDiffs = computePrefixDiffs(previousBlocks, blockBreakdown);

  return {
    messages,
    blockBreakdown,
    prefixDiffs,
    totalEstTokens,
    hasExplicitCacheBreakpoints,
  };
}
