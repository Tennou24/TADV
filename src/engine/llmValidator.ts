import { jsonrepair } from 'jsonrepair';
import { z } from 'zod';
import {
  BountyQuest,
  Entity,
  GameStateSnapshot,
  Role,
  StoryArc,
  StoryClock,
  WorldNode,
  WorldPack,
} from '../types/game';
import {
  LlmCodexOp,
  LlmEngineOp,
  LlmRollRequest,
  LlmSegment,
  ParsedTurnEnvelope,
} from '../types/llm';
import { Ruleset } from '../types/ruleset';
import { advanceClockMinutes } from './clock';
import { createCodexEntry } from './codex';
import { getPartyAverageLevel } from './dynamicEnemies';
import { addLifeStatXp } from './jobs';
import { computeCondition } from './lifeClock';
import { appendPhoneMessage, ensurePhoneState } from './lifePhone';
import { getNpcsAtVenue } from './lifeSchedules';
import { scheduleDate } from './dates';
import { applyBondDelta, createInitialRelationship, giveGiftToNpc } from './relationships';
import { normalizeRomajiSegments } from './romaji';
import { canBeIntimate, canGroupBeIntimate, isReservedSysFlag } from './intimacyGate';
import { createActiveExplicitScene } from './explicitCommands';
import type { ExplicitPositionPreset, HeatLevel } from '../types/lifeSim';
import {
  addItemToInventory,
  equipItemOnEntity,
  removeItemFromInventory,
} from './inventory';
import { buildRecruitedCompanionEntity } from './livingWorld';
import {
  normalizeCodexOp,
  normalizeRawEngineOp,
  normalizeRollRequest,
  normalizeSegment,
} from './llmOpNormalizer';
import {
  DEFAULT_STORY_DIRECTOR,
  applyQuestEventHook,
  computeContractRewards,
} from './quests';
import { autoInvestSkillPoints } from './skillTree';
import { grantXp, recalculateEntityDerived } from './stats';
import { applyDiscoverLocation, findWorldNode } from './worldNodes';
import {
  appendFeed,
  applyStatusEffect,
  executeBoundedAdHocAction,
  getCombatant,
  setCombatant,
} from './combat';

const SegmentSchema = z.object({
  type: z.enum(['narration', 'speech']),
  text: z.string().min(1),
  romaji: z.string().optional(),
  speaker: z.string().optional(),
  speakerId: z.string().optional(),
  role: z.string().optional(),
  emotion: z.string().optional(),
});

const RollRequestSchema = z.object({
  label: z.string().min(1),
  formula: z.string().min(1).default('1d20'),
  dc: z.number().int().min(1).max(40).optional(),
  advantageMode: z.enum(['normal', 'advantage', 'disadvantage']).optional(),
  actorId: z.string().optional(),
  contextNote: z.string().optional(),
});

const CodexOpSchema = z.object({
  op: z.literal('record_fact'),
  title: z.string().min(1),
  category: z.enum(['lore', 'location', 'npc', 'faction', 'item', 'rumor', 'event']).default('lore'),
  summary: z.string().min(1),
  keywords: z.array(z.string()).default([]),
  linkedEntityIds: z.array(z.string()).optional(),
  visibility: z.enum(['player', 'hidden_gm']).optional(),
  pinned: z.boolean().optional(),
});

const DynamicEnemySpecSchema = z.object({
  name: z.string().min(1),
  count: z.number().int().min(1).max(8).optional(),
  blurb: z.string().optional(),
  archetype: z.enum(['bruiser', 'skirmisher', 'caster', 'tank', 'support', 'beast']).optional(),
  threat: z.enum(['minion', 'standard', 'elite', 'rare', 'boss', 'overwhelming']).optional(),
  levelHint: z.number().int().min(1).max(99).optional(),
  band: z.enum(['Melee', 'Close', 'Far']).optional(),
  entityId: z.string().optional(),
  signatureMove: z.string().optional(),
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
  accentColor: z.string().optional(),
});

const CharacterAppearanceSchema = z.object({
  gender: z.string().optional(),
  age: z.string().optional(),
  height: z.string().optional(),
  weight: z.string().optional(),
  hairStyle: z.string().optional(),
  hairColor: z.string().optional(),
  eyeColor: z.string().optional(),
  bwh: z.string().optional(),
  build: z.string().optional(),
  notableFeatures: z.string().optional(),
  outfit: z.string().optional(),
});

const EngineOpSchema = z.discriminatedUnion('op', [
  z.object({ op: z.literal('travel'), toNodeId: z.string().min(1) }),
  z.object({
    op: z.literal('discover_location'),
    name: z.string().min(1),
    region: z.string().optional(),
    description: z.string().optional(),
    mode: z.enum(['rumor', 'enter']).optional(),
    safeZone: z.boolean().optional(),
    nodeType: z.enum(['town', 'guild', 'shop', 'field', 'dungeon']).optional(),
    travelMinutes: z.number().optional(),
    rumorHook: z.string().optional(),
    hasShop: z.boolean().optional(),
    hasBountyBoard: z.boolean().optional(),
    innCost: z.number().int().min(0).max(500).optional(),
    ambientNpcs: z
      .array(
        z.object({
          name: z.string().min(1),
          blurb: z.string().default('Local figure'),
          profile: CharacterAppearanceSchema.optional(),
          dialogueLine: z.string().optional(),
        }),
      )
      .optional(),
  }),
  z.object({
    op: z.literal('start_encounter'),
    encounterLabel: z.string().optional(),
    stakes: z.enum(['lethal', 'non_lethal']).optional(),
    mobIds: z.array(z.string()).optional(),
    enemies: z.array(DynamicEnemySpecSchema).optional(),
  }),
  z.object({
    op: z.literal('add_enemies'),
    enemies: z.array(DynamicEnemySpecSchema).min(1),
    reason: z.string().optional(),
  }),
  z.object({
    op: z.literal('end_combat'),
    outcome: z.enum(['fled', 'yielded', 'parley']),
    summary: z.string().min(1),
  }),
  z.object({ op: z.literal('attack'), targetId: z.string().min(1) }),
  z.object({ op: z.literal('skill'), skillId: z.string().min(1), targetId: z.string().min(1) }),
  z.object({ op: z.literal('guard') }),
  z.object({ op: z.literal('move'), direction: z.enum(['advance', 'retreat']) }),
  z.object({ op: z.literal('flee') }),
  z.object({ op: z.literal('use_item'), itemId: z.string().min(1), targetId: z.string().optional() }),
  z.object({ op: z.literal('talk_ambient'), npcId: z.string().min(1) }),
  z.object({ op: z.literal('accept_bounty'), questId: z.string().min(1) }),
  z.object({
    op: z.literal('ad_hoc_action'),
    actorId: z.string().optional(),
    targetId: z.string().min(1),
    damage: z.number(),
    description: z.string().min(1),
    statusKey: z.string().optional(),
    statusDuration: z.number().optional(),
  }),
  z.object({ op: z.literal('grant_affinity'), entityId: z.string().min(1), delta: z.number() }),
  z.object({ op: z.literal('add_npc_memory'), entityId: z.string().min(1), note: z.string().min(1) }),
  z.object({ op: z.literal('adjust_hp'), entityId: z.string().min(1), delta: z.number() }),
  z.object({ op: z.literal('adjust_mp'), entityId: z.string().min(1), delta: z.number() }),
  z.object({
    op: z.literal('start_story_arc'),
    title: z.string().min(1),
    premise: z.string().min(1),
    arcType: z.enum(['main', 'companion', 'faction', 'mystery']).optional(),
    stageTitle: z.string().optional(),
    objective: z.string().min(1),
    resolutionHint: z.string().optional(),
    deadlineDays: z.number().int().min(1).max(365).optional(),
  }),
  z.object({
    op: z.literal('advance_story_arc'),
    arcId: z.string().optional(),
    arcTitle: z.string().optional(),
    completedSummary: z.string().min(1),
    addClue: z.string().optional(),
    consequenceFlags: z.record(z.string(), z.string()).optional(),
    arcCompleted: z.boolean().optional(),
    nextStageTitle: z.string().optional(),
    nextStageSummary: z.string().optional(),
    nextStageObjective: z.string().optional(),
  }),
  z.object({
    op: z.literal('create_contract'),
    title: z.string().min(1),
    description: z.string().min(1),
    category: z.enum(['hunt', 'investigate', 'deliver', 'escort', 'duel', 'gather']).optional(),
    objectiveType: z
      .enum([
        'onMobKilled',
        'onEnemyKeywordKilled',
        'onItemLooted',
        'onNodeEntered',
        'onDialogueFlag',
        'onMilestone',
      ])
      .optional(),
    targetLabel: z.string().min(1),
    matchKeywords: z.array(z.string()).optional(),
    requiredCount: z.number().int().min(1).max(20).optional(),
    difficulty: z.enum(['minor', 'standard', 'major', 'elite']).optional(),
    giverName: z.string().optional(),
    expiresInDays: z.number().int().min(1).max(60).optional(),
    autoAccept: z.boolean().optional(),
  }),
  z.object({
    op: z.literal('progress_contract'),
    questId: z.string().optional(),
    title: z.string().optional(),
    delta: z.number().int().optional(),
    complete: z.boolean().optional(),
  }),
  z.object({
    op: z.literal('complete_contract'),
    questId: z.string().optional(),
    title: z.string().optional(),
  }),
  z.object({
    op: z.literal('start_clock'),
    label: z.string().min(1),
    kind: z.enum(['threat', 'mystery', 'opportunity']).default('threat'),
    segments: z.union([z.literal(4), z.literal(6), z.literal(8)]).default(4),
    onCompleteHint: z.string().min(1),
  }),
  z.object({
    op: z.literal('tick_clock'),
    clockId: z.string().optional(),
    label: z.string().optional(),
    delta: z.number().int().optional(),
  }),
  z.object({
    op: z.literal('grant_item'),
    itemId: z.string().optional(),
    name: z.string().min(1),
    type: z.enum(['weapon', 'armor', 'offhand', 'trinket', 'consumable', 'material']).optional(),
    rarity: z.enum(['common', 'uncommon', 'rare', 'epic', 'legendary']).optional(),
    slot: z.string().optional(),
    qty: z.number().int().min(1).max(20).optional(),
    description: z.string().optional(),
    baseValue: z.number().int().min(0).max(5000).optional(),
    statModifiers: z.record(z.string(), z.number()).optional(),
    consumableEffect: z
      .object({
        hpRestore: z.number().optional(),
        mpRestore: z.number().optional(),
        cleanse: z.boolean().optional(),
        usableInCombat: z.boolean().optional(),
        usableOutOfCombat: z.boolean().optional(),
      })
      .optional(),
  }),
  z.object({
    op: z.literal('remove_item'),
    itemId: z.string().optional(),
    name: z.string().optional(),
    qty: z.number().int().min(1).max(20).optional(),
  }),
  z.object({ op: z.literal('adjust_currency'), delta: z.number(), reason: z.string().optional() }),
  z.object({
    op: z.literal('equip_item'),
    entityId: z.string().optional(),
    itemId: z.string().optional(),
    name: z.string().optional(),
  }),
  z.object({
    op: z.literal('register_shop'),
    items: z
      .array(
        z.object({
          itemId: z.string().optional(),
          name: z.string().min(1),
          type: z.enum(['weapon', 'armor', 'offhand', 'trinket', 'consumable', 'material']).optional(),
          rarity: z.enum(['common', 'uncommon', 'rare', 'epic', 'legendary']).optional(),
          slot: z.string().optional(),
          qty: z.number().int().min(1).max(20).optional(),
          description: z.string().optional(),
          baseValue: z.number().int().min(1).max(5000).optional(),
          priceOverride: z.number().int().min(1).max(5000).optional(),
          statModifiers: z.record(z.string(), z.number()).optional(),
        }),
      )
      .min(1),
  }),
  z.object({
    op: z.literal('spawn_npc'),
    name: z.string().min(1),
    blurb: z.string().min(1),
    profile: CharacterAppearanceSchema.optional(),
    dialogueLine: z.string().optional(),
    role: z.string().optional(),
  }),
  z.object({
    op: z.literal('recruit_companion'),
    name: z.string().min(1),
    entityId: z.string().optional(),
    role: z.enum(['Tank', 'Healer', 'DPS', 'Support']).optional(),
    blurb: z.string().optional(),
    profile: CharacterAppearanceSchema.optional(),
    voice: z.string().optional(),
    never: z.string().optional(),
    samples: z.array(z.string()).optional(),
    addToParty: z.boolean().optional(),
  }),
  z.object({
    op: z.literal('leave_party'),
    entityId: z.string().optional(),
    name: z.string().optional(),
  }),
  z.object({ op: z.literal('set_mood'), entityId: z.string().min(1), mood: z.string().min(1) }),
  z.object({
    op: z.literal('apply_status'),
    entityId: z.string().min(1),
    statusKey: z.string().min(1),
    duration: z.number().int().min(1).max(10).optional(),
  }),
  z.object({
    op: z.literal('clear_status'),
    entityId: z.string().min(1),
    statusKey: z.string().min(1),
  }),
  z.object({ op: z.literal('set_flag'), flag: z.string().min(1) }),
  z.object({ op: z.literal('advance_time'), minutes: z.number() }),
  z.object({ op: z.literal('rest'), kind: z.enum(['short', 'long']).default('short') }),
  z.object({
    op: z.literal('grant_xp'),
    tier: z.enum(['minor', 'moderate', 'major']).default('minor'),
    amount: z.number().finite().positive().max(2000).optional(),
    reason: z.string().optional(),
  }),
  // Bounded Slice-of-Life ops (gated strictly to slice_of_life at runtime)
  z.object({
    op: z.literal('adjust_bond'),
    entityId: z.string().min(1),
    delta: z.number().finite(),
    reason: z.string().optional(),
  }),
  z.object({
    op: z.literal('adjust_life_stat'),
    stat: z.enum(['charm', 'wit', 'craft', 'fitness', 'empathy']),
    xpDelta: z.number().finite(),
  }),
  z.object({
    op: z.literal('adjust_energy_mood'),
    energyDelta: z.number().finite().optional(),
    moodDelta: z.number().finite().optional(),
  }),
  z.object({
    op: z.literal('gift_item'),
    entityId: z.string().min(1),
    itemId: z.string().min(1),
  }),
  z.object({
    op: z.literal('log_relationship_milestone'),
    entityId: z.string().min(1),
    label: z.string().min(1),
  }),
  z.object({
    op: z.literal('propose_date'),
    entityId: z.string().min(1),
    venueNodeId: z.string().optional(),
    dayOffset: z.number().int().min(0).max(14).optional(),
    slot: z.enum(['morning', 'afternoon', 'evening', 'night']).optional(),
    kind: z.enum(['hangout', 'date']).optional(),
  }),
  z.object({
    op: z.literal('send_phone_ping'),
    entityId: z.string().min(1),
    text: z.string().min(1),
  }),
  z.object({
    op: z.literal('update_life_profile_discovery'),
    entityId: z.string().min(1),
    tag: z.string().min(1),
    reaction: z.enum(['loved', 'liked', 'disliked', 'hated']),
  }),
  // Stage 7 opt-in explicit sex ops (deterministically gated on pre-turn canBeIntimate)
  z.object({
    op: z.literal('begin_scene'),
    partnerIds: z.array(z.string().min(1)).min(1),
    tempo: z.enum(['gentle', 'steady', 'rough']).optional(),
    position: z.string().optional(),
  }),
  z.object({
    op: z.literal('escalate_intimacy'),
    partnerIds: z.array(z.string().min(1)).optional(),
    targetHeat: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]).optional(),
    act: z.string().optional(),
    tempo: z.enum(['gentle', 'steady', 'rough']).optional(),
    position: z.string().optional(),
  }),
]);

function extractJsonCandidate(raw: string): string {
  const withoutThink = raw
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/<thinking>[\s\S]*?<\/thinking>/gi, '')
    .trim();
  const closedFence = withoutThink.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (closedFence?.[1]) return closedFence[1].trim();
  const openFence = withoutThink.match(/```(?:json)?\s*([\s\S]*)$/i);
  const working = openFence?.[1]?.trim() ?? withoutThink;
  const firstBrace = working.indexOf('{');
  const lastBrace = working.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return working.slice(firstBrace, lastBrace + 1);
  }
  if (firstBrace >= 0) {
    return working.slice(firstBrace);
  }
  return working;
}

function formatFirstZodIssue(err: z.ZodError): string {
  const firstIssue = err.issues[0];
  if (!firstIssue) return '';
  return ` (${firstIssue.path.length > 0 ? `${firstIssue.path.join('.')}: ` : ''}${firstIssue.message})`;
}

/**
 * Never-crash JSON repair + op-by-op validation.
 * Repairs minor typos with `jsonrepair`, keeps every valid segment/op, and logs
 * amber warning messages for invalid ops instead of crashing.
 */
export function repairAndValidateTurnEnvelope(
  rawText: string,
): { ok: true; envelope: ParsedTurnEnvelope } | { ok: false; error: string } {
  const candidate = extractJsonCandidate(rawText);
  if (!candidate) {
    return { ok: false, error: 'Model returned empty output.' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(candidate);
  } catch {
    try {
      const repaired = jsonrepair(candidate);
      parsed = JSON.parse(repaired);
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? `JSON parse failed: ${err.message}` : 'JSON parse failed.',
      };
    }
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: 'Expected a JSON object at top level.' };
  }

  const obj = parsed as Record<string, unknown>;
  const warnings: string[] = [];

  const segments: LlmSegment[] = [];
  if (Array.isArray(obj.segments)) {
    for (let i = 0; i < obj.segments.length; i++) {
      const res = SegmentSchema.safeParse(normalizeSegment(obj.segments[i]));
      if (res.success) {
        segments.push(res.data);
      } else {
        warnings.push(`Skipped invalid segment #${i + 1}${formatFirstZodIssue(res.error)}`);
      }
    }
  }

  const engine_ops: LlmEngineOp[] = [];
  if (Array.isArray(obj.engine_ops)) {
    for (let i = 0; i < obj.engine_ops.length; i++) {
      const normalized = normalizeRawEngineOp(obj.engine_ops[i]);
      const res = EngineOpSchema.safeParse(normalized);
      if (res.success) {
        engine_ops.push(res.data);
      } else {
        const rawOp = (obj.engine_ops[i] as { op?: string } | null)?.op ?? `#${i + 1}`;
        warnings.push(`Skipped op "${rawOp}"${formatFirstZodIssue(res.error)}`);
      }
    }
  }

  const codex_ops: LlmCodexOp[] = [];
  if (Array.isArray(obj.codex_ops)) {
    for (let i = 0; i < obj.codex_ops.length; i++) {
      const res = CodexOpSchema.safeParse(normalizeCodexOp(obj.codex_ops[i]));
      if (res.success) {
        codex_ops.push(res.data);
      } else {
        warnings.push(`Skipped invalid codex_op #${i + 1}${formatFirstZodIssue(res.error)}`);
      }
    }
  }

  let roll_request: LlmRollRequest | undefined;
  if (obj.roll_request && typeof obj.roll_request === 'object') {
    const res = RollRequestSchema.safeParse(normalizeRollRequest(obj.roll_request));
    if (res.success) {
      roll_request = res.data;
    } else {
      warnings.push(`Skipped malformed roll_request${formatFirstZodIssue(res.error)}`);
    }
  }

  const turn_cost = obj.turn_cost === 'action' ? 'action' : 'free';
  let heat: HeatLevel | undefined;
  const rawHeat =
    typeof obj.heat === 'number'
      ? obj.heat
      : typeof obj.heat === 'string' && obj.heat.trim() !== ''
        ? Number(obj.heat.trim())
        : NaN;
  if (Number.isFinite(rawHeat)) {
    heat = Math.max(0, Math.min(3, Math.round(rawHeat))) as HeatLevel;
  }

  if (segments.length === 0 && engine_ops.length === 0 && !roll_request && codex_ops.length === 0) {
    return {
      ok: false,
      error: 'Response JSON contained no valid segments, ops, or roll_request.',
    };
  }

  return {
    ok: true,
    envelope: {
      segments,
      engine_ops,
      codex_ops,
      roll_request,
      turn_cost,
      ...(heat !== undefined ? { heat } : {}),
      warnings,
    },
  };
}

function findEntityForSpeaker(
  state: GameStateSnapshot,
  pack: WorldPack,
  speakerId?: string,
  speakerName?: string,
): { id: string; name: string; role: Role; monogram: string; accentColor: string; portraitId?: string; portraitFit?: 'cover' | 'contain' } | undefined {
  if (speakerId && state.entities[speakerId]) {
    const e = state.entities[speakerId];
    return {
      id: e.id,
      name: e.name,
      role: e.role,
      monogram: e.monogram,
      accentColor: e.accentColor,
      portraitId: e.portraitId,
      portraitFit: e.portraitFit,
    };
  }
  const lower = speakerName?.trim().toLowerCase();
  if (lower) {
    const matchEnt = Object.values(state.entities).find((e) => e.name.toLowerCase() === lower);
    if (matchEnt) {
      return {
        id: matchEnt.id,
        name: matchEnt.name,
        role: matchEnt.role,
        monogram: matchEnt.monogram,
        accentColor: matchEnt.accentColor,
        portraitId: matchEnt.portraitId,
        portraitFit: matchEnt.portraitFit,
      };
    }
    const node = findWorldNode(pack, state, state.currentNodeId);
    const matchAmb = node?.ambientNpcs.find(
      (a) => a.id === speakerId || a.name.toLowerCase() === lower || a.name.toLowerCase().includes(lower),
    );
    if (matchAmb) {
      return {
        id: matchAmb.id,
        name: matchAmb.name,
        role: 'NPC',
        monogram: matchAmb.name.slice(0, 1).toUpperCase(),
        accentColor: '#94a3b8',
      };
    }
  }
  if (speakerName) {
    return {
      id: speakerId ?? `npc_${speakerName.toLowerCase().replace(/[^a-z0-9]/g, '_')}`,
      name: speakerName,
      role: 'NPC',
      monogram: speakerName.slice(0, 1).toUpperCase(),
      accentColor: '#818cf8',
    };
  }
  return undefined;
}

export function applyValidatedEnvelopeExtras(
  state: GameStateSnapshot,
  envelope: ParsedTurnEnvelope,
  ruleset: Ruleset,
  pack: WorldPack,
  meta: {
    usagePill?: string;
    inspectorId?: string;
    turnCountForCodex: number;
    npcSheetSchema?: import('../types/llm').NpcSheetFieldDef[];
  },
): { state: GameStateSnapshot; warnings: string[]; appliedNotes: string[] } {
  let next = state;
  const preTurnSnapshot = state;
  const warnings: string[] = [...envelope.warnings];
  const appliedNotes: string[] = [];

  const getPresentIds = (st: GameStateSnapshot): Set<string> => {
    const curNode = findWorldNode(pack, st, st.currentNodeId);
    return new Set([
      ...st.partyIds,
      ...(curNode?.ambientNpcs.map((a) => a.id) ?? []),
    ]);
  };

  // Keep livePack synced as dynamic items are created during this turn
  const mergePack = (st: GameStateSnapshot): WorldPack => {
    const dyn = st.dynamicItems ?? [];
    if (dyn.length === 0) return pack;
    const seen = new Set(pack.items.map((i) => i.id));
    const extra = dyn.filter((i) => !seen.has(i.id));
    return extra.length > 0 ? { ...pack, items: [...pack.items, ...extra] } : pack;
  };
  const upsertDynamicNode = (st: GameStateSnapshot, updatedNode: WorldNode): GameStateSnapshot => {
    const cur = [...(st.dynamicNodes ?? [])];
    const idx = cur.findIndex((n) => n.id === updatedNode.id);
    if (idx === -1) cur.push(updatedNode);
    else cur[idx] = updatedNode;
    return { ...st, dynamicNodes: cur };
  };
  const findAmbientInRoom = (st: GameStateSnapshot, idOrName: string) => {
    const curNode = findWorldNode(pack, st, st.currentNodeId);
    const lower = idOrName.trim().toLowerCase();
    return curNode?.ambientNpcs.find((a) => a.id === idOrName || a.name.toLowerCase() === lower);
  };
  const resolveEntityOrAmbient = (st: GameStateSnapshot, idOrName: string) => {
    const presentIds = getPresentIds(st);
    const lower = idOrName.trim().toLowerCase();
    const ent =
      st.entities[idOrName] ??
      ((lower === 'player' || lower === 'protagonist' || lower === 'self')
        ? st.partyIds.map((id) => st.entities[id]).find((e) => e?.isPlayer)
        : Object.values(st.entities).find((e) => e.name.toLowerCase() === lower));
    if (ent && presentIds.has(ent.id)) return { kind: 'entity' as const, entity: ent };
    const amb = findAmbientInRoom(st, idOrName);
    if (amb) return { kind: 'ambient' as const, ambient: amb };
    return null;
  };
  const resolvePresentLivingEntity = (st: GameStateSnapshot, idOrName: string): Entity | undefined => {
    const presentIds = getPresentIds(st);
    const direct = st.entities[idOrName];
    if (direct && presentIds.has(direct.id) && !direct.isEnemy && !direct.dead) return direct;
    const lower = idOrName.trim().toLowerCase();
    if (!lower) return undefined;
    if (lower === 'player' || lower === 'protagonist' || lower === 'self') {
      const player = st.partyIds.map((id) => st.entities[id]).find((e) => e?.isPlayer);
      return player && !player.dead ? player : undefined;
    }
    return Object.values(st.entities).find(
      (e) => !e.isEnemy && !e.dead && presentIds.has(e.id) && e.name.toLowerCase() === lower,
    );
  };

  // Apply non-dispatch entity/memory/affinity/ad-hoc/discovery/world/economy/cast ops directly here
  const COMBAT_BLOCKED_EXTRA_OPS = new Set([
    'discover_location',
    'adjust_hp',
    'adjust_mp',
    'start_story_arc',
    'advance_story_arc',
    'create_contract',
    'progress_contract',
    'complete_contract',
    'grant_item',
    'remove_item',
    'adjust_currency',
    'equip_item',
    'register_shop',
    'spawn_npc',
    'recruit_companion',
    'leave_party',
    'apply_status',
    'clear_status',
    'advance_time',
    'rest',
    'grant_xp',
  ]);
  const RPG_ONLY_EXTRA_OPS = new Set([
    'discover_location',
    'adjust_hp',
    'adjust_mp',
    'start_story_arc',
    'advance_story_arc',
    'create_contract',
    'progress_contract',
    'complete_contract',
    'start_clock',
    'tick_clock',
    'equip_item',
    'recruit_companion',
    'leave_party',
    'apply_status',
    'clear_status',
    'advance_time',
    'rest',
    'grant_xp',
  ]);
  for (const op of envelope.engine_ops) {
    if (next.combat?.active && COMBAT_BLOCKED_EXTRA_OPS.has(op.op)) {
      warnings.push(`Skipped ${op.op} (blocked during active combat)`);
      continue;
    }
    if ((next.gameMode ?? 'rpg') === 'slice_of_life' && next.lifeSim && RPG_ONLY_EXTRA_OPS.has(op.op)) {
      warnings.push(`Blocked RPG op "${op.op}" in slice_of_life mode`);
      continue;
    }
    if (op.op === 'discover_location') {
      const livePack = mergePack(next);
      const res = applyDiscoverLocation(next, livePack, {
        name: op.name,
        region: op.region,
        description: op.description,
        mode: op.mode ?? 'rumor',
        safeZone: op.safeZone,
        nodeType: op.nodeType,
        travelMinutes: op.travelMinutes,
        rumorHook: op.rumorHook,
        hasShop: op.hasShop,
        hasBountyBoard: op.hasBountyBoard,
        innCost: op.innCost,
        ambientNpcs: op.ambientNpcs,
      });
      next = res.state;
      if (res.entered && res.nodeId) {
        const mins = Math.max(5, Math.min(1440, Math.round(op.travelMinutes ?? 15)));
        const clk = advanceClockMinutes(next, mins, ruleset, livePack);
        next = clk.state;
        const hook = applyQuestEventHook(next.bounties, 'onNodeEntered', res.nodeId, 1);
        next = { ...next, bounties: hook.bounties };
        for (const m of clk.messages) next = appendFeed(next, 'system', m, { pills: ['Clock Reset'] });
        for (const qm of hook.updates) next = appendFeed(next, 'quest', qm, { pills: ['Quest Updated'] });
      }
      if (res.warning) warnings.push(res.warning);
      if (res.entered || res.exitAdded) appliedNotes.push(res.note);
    } else if (op.op === 'ad_hoc_action') {
      if ((next.gameMode ?? 'rpg') !== 'rpg' || !next.combat?.active) {
        warnings.push('Skipped ad_hoc_action (battles are played directly inside BattleStage)');
        continue;
      }
      const player = next.partyIds.map((id) => next.entities[id]).find((e) => e?.isPlayer);
      const actorId = op.actorId && getCombatant(next, op.actorId) ? op.actorId : player?.id;
      if (!actorId) {
        warnings.push('Skipped ad_hoc_action (no active player)');
        continue;
      }
      const prevFeedLen = next.feed.length;
      const res = executeBoundedAdHocAction(
        next,
        actorId,
        op.targetId,
        op.damage,
        op.description,
        op.statusKey,
        op.statusDuration,
        ruleset,
        mergePack(next),
      );
      next = res.state;
      warnings.push(...res.clampedNotes);
      if (next.feed.length > prevFeedLen) {
        appliedNotes.push(`ad_hoc:${op.description}`);
      }
    } else if (op.op === 'grant_affinity') {
      const resolved = resolveEntityOrAmbient(next, op.entityId);
      if (!resolved) {
        warnings.push(`Skipped affinity for missing/absent "${op.entityId}"`);
        continue;
      }
      const clamped = Math.max(-5, Math.min(5, Math.round(op.delta)));
      if (resolved.kind === 'entity') {
        const ent = resolved.entity;
        next = {
          ...next,
          entities: {
            ...next.entities,
            [ent.id]: { ...ent, affinity: (ent.affinity ?? 0) + clamped },
          },
        };
        appliedNotes.push(`${ent.name} bond ${clamped >= 0 ? `+${clamped}` : clamped}`);
      } else {
        const amb = resolved.ambient;
        const curAmb = next.ambientNpcState?.[amb.id] ?? {};
        next = {
          ...next,
          ambientNpcState: {
            ...(next.ambientNpcState ?? {}),
            [amb.id]: { ...curAmb, affinity: (curAmb.affinity ?? 0) + clamped },
          },
        };
        appliedNotes.push(`${amb.name} bond ${clamped >= 0 ? `+${clamped}` : clamped}`);
      }
    } else if (op.op === 'add_npc_memory') {
      const resolved = resolveEntityOrAmbient(next, op.entityId);
      if (!resolved) {
        warnings.push(`Skipped memory for absent NPC "${op.entityId}"`);
        continue;
      }
      const mem = {
        id: `mem_${next.nextIdCounter}`,
        nodeId: next.currentNodeId,
        text: op.note.trim().slice(0, 180),
        day: next.clock.day,
      };
      if (resolved.kind === 'entity') {
        const ent = resolved.entity;
        next = {
          ...next,
          entities: {
            ...next.entities,
            [ent.id]: { ...ent, memoryNotes: [...(ent.memoryNotes ?? []), mem].slice(-12) },
          },
          nextIdCounter: next.nextIdCounter + 1,
        };
        appliedNotes.push(`Memory logged for ${ent.name}`);
      } else {
        const amb = resolved.ambient;
        const curAmb = next.ambientNpcState?.[amb.id] ?? {};
        next = {
          ...next,
          ambientNpcState: {
            ...(next.ambientNpcState ?? {}),
            [amb.id]: { ...curAmb, memoryNotes: [...(curAmb.memoryNotes ?? []), mem].slice(-12) },
          },
          nextIdCounter: next.nextIdCounter + 1,
        };
        appliedNotes.push(`Memory logged for ${amb.name}`);
      }
    } else if (op.op === 'adjust_hp' || op.op === 'adjust_mp') {
      const ent = resolvePresentLivingEntity(next, op.entityId);
      if (!ent) {
        warnings.push(`Skipped ${op.op} (missing, absent, or dead entity "${op.entityId}")`);
        continue;
      }
      const poolKey = op.op === 'adjust_hp' ? 'hp' : 'mp';
      const maxVal = ent.derived[poolKey === 'hp' ? 'max_hp' : 'max_mp'] ?? 1;
      const cap = Math.max(5, Math.round(maxVal * 0.5));
      const clampedDelta = Math.max(-cap, Math.min(cap, Math.round(op.delta)));
      const nextVal = Math.max(0, Math.min(maxVal, ent.pools[poolKey] + clampedDelta));
      const becomingDowned = poolKey === 'hp' && nextVal <= 0 && !ent.downed;
      const recoveringFromDowned = poolKey === 'hp' && nextVal > 0 && ent.downed;
      let updated: Entity = {
        ...ent,
        pools: { ...ent.pools, [poolKey]: nextVal },
        downed: poolKey === 'hp' && nextVal <= 0 ? true : recoveringFromDowned ? false : ent.downed,
      };
      if (becomingDowned) {
        updated = applyStatusEffect(updated, 'downed', 99, 'narrative', ruleset, mergePack(next)).entity;
      } else if (recoveringFromDowned) {
        updated = {
          ...updated,
          deathSaves: { successes: 0, failures: 0 },
          statuses: updated.statuses.filter((s) => s.key !== 'downed'),
        };
      }
      next = { ...next, entities: { ...next.entities, [ent.id]: updated } };
      appliedNotes.push(`${ent.name} ${clampedDelta >= 0 ? `+${clampedDelta}` : clampedDelta} ${poolKey.toUpperCase()}`);
    } else if (op.op === 'start_story_arc') {
      const norm = op.title.trim().toLowerCase();
      const existing = (next.storyArcs ?? []).find((a) => a.title.trim().toLowerCase() === norm);
      if (existing) {
        warnings.push(`Skipped duplicate story arc "${op.title}"`);
        continue;
      }
      const arc: StoryArc = {
        id: `arc_${next.nextIdCounter}`,
        title: op.title.trim(),
        premise: op.premise.trim(),
        status: 'active',
        arcType: op.arcType ?? 'main',
        involvedIds: [...next.partyIds],
        completedStageSummaries: [],
        clues: [],
        deadlineDay: op.deadlineDays ? next.clock.day + op.deadlineDays : undefined,
        consequenceFlags: {},
        currentStage: {
          title: op.stageTitle?.trim() || 'Opening Lead',
          summary: op.premise.trim(),
          objective: op.objective.trim(),
          resolutionHint: op.resolutionHint?.trim(),
        },
      };
      next = {
        ...next,
        storyArcs: [arc, ...(next.storyArcs ?? [])],
        nextIdCounter: next.nextIdCounter + 1,
      };
      next = appendFeed(next, 'quest', `Started Story Arc: ${arc.title}`, { pills: ['Story Arc'] });
      appliedNotes.push(`Arc +${arc.title}`);
    } else if (op.op === 'advance_story_arc') {
      const normTitle = op.arcTitle?.trim().toLowerCase();
      const arcs = [...(next.storyArcs ?? [])];
      const idx = arcs.findIndex((a) =>
        op.arcId
          ? a.id === op.arcId
          : normTitle
            ? a.title.trim().toLowerCase() === normTitle && a.status === 'active'
            : a.status === 'active',
      );
      if (idx === -1) {
        warnings.push(`Skipped advance_story_arc (no matching arc found)`);
        continue;
      }
      const targetArc = arcs[idx];
      const arcCompleted = Boolean(op.arcCompleted || !op.nextStageObjective?.trim());
      const clues = [...(targetArc.clues ?? [])];
      if (op.addClue?.trim() && !clues.includes(op.addClue.trim())) {
        clues.push(op.addClue.trim());
      }
      arcs[idx] = {
        ...targetArc,
        status: arcCompleted ? 'completed' : 'active',
        completedStageSummaries: [...targetArc.completedStageSummaries, op.completedSummary.trim()],
        clues,
        consequenceFlags: { ...targetArc.consequenceFlags, ...(op.consequenceFlags ?? {}) },
        currentStage: arcCompleted
          ? null
          : {
              title: op.nextStageTitle?.trim() || 'Next Lead',
              summary: op.nextStageSummary?.trim() || op.completedSummary.trim(),
              objective: op.nextStageObjective!.trim(),
            },
      };
      const curDir = next.storyDirector ?? DEFAULT_STORY_DIRECTOR;
      next = {
        ...next,
        storyArcs: arcs,
        storyDirector: { ...curDir, turnsSinceArcBeat: 0 },
      };
      next = appendFeed(
        next,
        'quest',
        arcCompleted
          ? `Story Arc Completed: ${targetArc.title}! ${op.completedSummary}`
          : `Arc Updated (${targetArc.title}): ${op.nextStageTitle?.trim() || op.nextStageObjective!.trim()}`,
        { pills: [arcCompleted ? 'Arc Complete' : 'Arc Beat'] },
      );
      appliedNotes.push(arcCompleted ? `Arc done: ${targetArc.title}` : `Arc beat: ${targetArc.title}`);
    } else if (op.op === 'create_contract') {
      const norm = op.title.trim().toLowerCase();
      if ((next.bounties ?? []).some((q) => q.status !== 'turned_in' && q.title.trim().toLowerCase() === norm)) {
        warnings.push(`Skipped duplicate contract "${op.title}"`);
        continue;
      }
      const diff = op.difficulty ?? 'standard';
      const rewards = computeContractRewards(getPartyAverageLevel(next), diff);
      const keywords =
        op.matchKeywords && op.matchKeywords.length > 0
          ? op.matchKeywords.map((k) => k.trim()).filter(Boolean)
          : [op.targetLabel.trim()];
      const quest: BountyQuest = {
        id: `q_${next.nextIdCounter}`,
        templateId: `dyn_${next.nextIdCounter}`,
        title: op.title.trim(),
        description: op.description.trim(),
        objectiveType: op.objectiveType ?? 'onMilestone',
        targetId: keywords[0]?.toLowerCase().replace(/[^a-z0-9]+/g, '_') || `target_${next.nextIdCounter}`,
        targetLabel: op.targetLabel.trim(),
        progress: 0,
        requiredCount: op.requiredCount ?? 1,
        status: op.autoAccept === false ? 'available' : 'active',
        rewardGold: rewards.rewardGold,
        rewardXp: rewards.rewardXp,
        createdDay: next.clock.day,
        difficulty: diff,
        category: op.category ?? 'investigate',
        giverName: op.giverName?.trim() || undefined,
        giverNodeId: op.giverName?.trim() ? next.currentNodeId : undefined,
        turnInMode: op.giverName?.trim() ? 'giver_node' : 'anywhere',
        matchKeywords: keywords,
        expiresOnDay: op.expiresInDays ? next.clock.day + op.expiresInDays : undefined,
        isDynamic: true,
      };
      next = {
        ...next,
        bounties: [quest, ...(next.bounties ?? [])],
        nextIdCounter: next.nextIdCounter + 1,
      };
      const currShort = ruleset.currencies[0]?.shortLabel ?? 'g';
      next = appendFeed(
        next,
        'quest',
        `New contract: ${quest.title} (${quest.rewardGold}${currShort} · ${quest.rewardXp} XP)`,
        { pills: [quest.status === 'active' ? 'Contract Accepted' : 'Contract Available'] },
      );
      appliedNotes.push(`Contract +${quest.title}`);
    } else if (op.op === 'progress_contract') {
      const norm = op.title?.trim().toLowerCase();
      const qidNorm = op.questId?.trim().toLowerCase();
      const activeList = (next.bounties ?? []).filter((q) => q.status === 'active');
      const quest =
        activeList.find((q) => (op.questId && q.id === op.questId) || (norm && q.title.trim().toLowerCase() === norm)) ??
        activeList.find(
          (q) =>
            (qidNorm && q.title.trim().toLowerCase() === qidNorm) ||
            (norm && q.title.trim().toLowerCase().includes(norm)),
        );
      if (!quest) {
        warnings.push(`Skipped progress_contract (no matching active contract)`);
        continue;
      }
      const delta = Math.max(1, Math.min(10, Math.round(op.delta ?? 1)));
      const nextProgress = op.complete
        ? quest.requiredCount
        : Math.min(quest.requiredCount, quest.progress + delta);
      const done = nextProgress >= quest.requiredCount;
      next = {
        ...next,
        bounties: next.bounties.map((q) =>
          q.id === quest.id
            ? { ...q, progress: nextProgress, status: done ? 'completed' : 'active' }
            : q,
        ),
      };
      next = appendFeed(
        next,
        'quest',
        done
          ? `[Quest Ready] ${quest.title} (${nextProgress}/${quest.requiredCount})!`
          : `[Quest Updated] ${quest.title} (${nextProgress}/${quest.requiredCount})`,
        { pills: [done ? 'Ready to Turn In' : 'Quest Updated'] },
      );
      appliedNotes.push(`${quest.title} ${nextProgress}/${quest.requiredCount}`);
    } else if (op.op === 'complete_contract') {
      const norm = op.title?.trim().toLowerCase();
      const qidNorm = op.questId?.trim().toLowerCase();
      const openList = (next.bounties ?? []).filter((q) => q.status === 'active' || q.status === 'completed');
      const quest =
        openList.find((q) => (op.questId && q.id === op.questId) || (norm && q.title.trim().toLowerCase() === norm)) ??
        openList.find(
          (q) =>
            (qidNorm && q.title.trim().toLowerCase() === qidNorm) ||
            (norm && q.title.trim().toLowerCase().includes(norm)),
        );
      if (!quest) {
        warnings.push(`Skipped complete_contract (no matching contract)`);
        continue;
      }
      const curNode = findWorldNode(pack, next, next.currentNodeId);
      const canTurnInHere =
        quest.turnInMode === 'anywhere' ||
        (quest.turnInMode === 'giver_node' && quest.giverNodeId === next.currentNodeId) ||
        (!quest.giverNodeId && Boolean(curNode?.hasBountyBoard));
      if (!canTurnInHere) {
        warnings.push(`Skipped complete_contract ("${quest.title}" must be turned in at ${quest.giverName || 'its turn-in location'})`);
        continue;
      }
      const nextBounties = next.bounties.map((q) =>
        q.id === quest.id ? { ...q, progress: q.requiredCount, status: 'turned_in' as const } : q,
      );
      const nextEntities = { ...next.entities };
      const lvlMsgs: string[] = [];
      const livePack = mergePack(next);
      for (const id of next.partyIds) {
        const ent = nextEntities[id];
        if (!ent || ent.dead) continue;
        const g = grantXp(ent, quest.rewardXp, ruleset, livePack);
        const progressed =
          g.leveledUp && !g.entity.isPlayer && (g.entity.buildMode ?? 'auto') === 'auto'
            ? autoInvestSkillPoints(g.entity, ruleset, livePack)
            : g.entity;
        nextEntities[id] = progressed;
        if (g.leveledUp) lvlMsgs.push(`${progressed.name} reached Lv ${progressed.level}!`);
      }
      const currShort = ruleset.currencies[0]?.shortLabel ?? 'g';
      next = {
        ...next,
        bounties: nextBounties,
        entities: nextEntities,
        currencies: {
          ...next.currencies,
          gold: (next.currencies.gold ?? 0) + quest.rewardGold,
        },
      };
      next = appendFeed(next, 'quest', `Completed contract: ${quest.title}!`, {
        pills: [`+${quest.rewardGold}${currShort}`, `+${quest.rewardXp} XP`],
      });
      for (const m of lvlMsgs) next = appendFeed(next, 'system', `⬆ ${m}`, { pills: ['Level Up'] });
      appliedNotes.push(`Completed ${quest.title}`);
    } else if (op.op === 'start_clock') {
      const norm = op.label.trim().toLowerCase();
      if ((next.storyClocks ?? []).some((c) => !c.completed && c.label.trim().toLowerCase() === norm)) {
        warnings.push(`Skipped duplicate clock "${op.label}"`);
        continue;
      }
      const clock: StoryClock = {
        id: `clk_${next.nextIdCounter}`,
        label: op.label.trim(),
        kind: op.kind,
        filled: 0,
        segments: op.segments,
        onCompleteHint: op.onCompleteHint.trim(),
        completed: false,
      };
      next = {
        ...next,
        storyClocks: [...(next.storyClocks ?? []), clock],
        nextIdCounter: next.nextIdCounter + 1,
      };
      next = appendFeed(next, 'system', `Clock started: ${clock.label} (0/${clock.segments}).`, {
        pills: ['Story Clock'],
      });
      appliedNotes.push(`Clock +${clock.label}`);
    } else if (op.op === 'tick_clock') {
      const norm = op.label?.trim().toLowerCase();
      const cidNorm = op.clockId?.trim().toLowerCase();
      const clocks = [...(next.storyClocks ?? [])];
      let idx = clocks.findIndex((c) =>
        op.clockId ? c.id === op.clockId : norm ? c.label.trim().toLowerCase() === norm : false,
      );
      if (idx === -1) {
        idx = clocks.findIndex(
          (c) =>
            (cidNorm && c.label.trim().toLowerCase() === cidNorm) ||
            (norm && c.label.trim().toLowerCase().includes(norm)),
        );
      }
      if (idx === -1) {
        warnings.push(`Skipped tick_clock (clock not found)`);
        continue;
      }
      const target = clocks[idx];
      if (target.completed) {
        warnings.push(`Skipped tick_clock (clock "${target.label}" is already completed)`);
        continue;
      }
      const delta = Math.max(-2, Math.min(3, Math.round(op.delta ?? 1)));
      const filled = Math.max(0, Math.min(target.segments, target.filled + delta));
      const nowDone = filled >= target.segments;
      clocks[idx] = { ...target, filled, completed: nowDone };
      next = { ...next, storyClocks: clocks };
      next = appendFeed(
        next,
        nowDone ? 'warning' : 'system',
        nowDone
          ? `Clock filled: ${target.label} (${filled}/${target.segments}) — ${target.onCompleteHint}`
          : `Clock updated: ${target.label} (${filled}/${target.segments}).`,
        { pills: [nowDone ? 'Clock Triggered' : 'Story Clock'] },
      );
      appliedNotes.push(`${target.label} ${filled}/${target.segments}`);
    } else if (op.op === 'grant_item') {
      const livePackBefore = mergePack(next);
      const normName = op.name.trim().toLowerCase();
      let itemDef = livePackBefore.items.find(
        (i) => (op.itemId && i.id === op.itemId) || i.name.toLowerCase() === normName,
      );
      let nextDynamicItems = [...(next.dynamicItems ?? [])];
      if (!itemDef) {
        const slug = op.name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 30) || 'item';
        const newId = op.itemId?.trim() || `dyn_item_${slug}_${next.nextIdCounter}`;
        const itemType = op.type ?? (op.slot ? (op.slot === 'weapon' || op.slot === 'offhand' || op.slot === 'armor' || op.slot === 'trinket' ? op.slot : 'trinket') : op.consumableEffect ? 'consumable' : 'material');
        const clampedMods: Record<string, number> | undefined = op.statModifiers
          ? Object.fromEntries(
              Object.entries(op.statModifiers).map(([k, v]) => [k, Math.max(-5, Math.min(20, Math.round(v)))]),
            )
          : undefined;
        itemDef = {
          id: newId,
          name: op.name.trim(),
          type: itemType,
          rarity: op.rarity ?? 'common',
          description: op.description?.trim() || `Acquired ${op.name.trim()}.`,
          slot: op.slot || (itemType === 'weapon' || itemType === 'armor' || itemType === 'offhand' || itemType === 'trinket' ? itemType : undefined),
          stackable: itemType === 'consumable' || itemType === 'material',
          maxStack: itemType === 'consumable' || itemType === 'material' ? 99 : 1,
          baseValue: Math.max(1, Math.min(5000, Math.round(op.baseValue ?? 20))),
          statModifiers: clampedMods,
          consumableEffect: op.consumableEffect
            ? {
                healHp: op.consumableEffect.hpRestore ? Math.max(0, Math.min(200, Math.round(op.consumableEffect.hpRestore))) : undefined,
                healMp: op.consumableEffect.mpRestore ? Math.max(0, Math.min(200, Math.round(op.consumableEffect.mpRestore))) : undefined,
                cleanseStatuses: op.consumableEffect.cleanse ? ['poisoned', 'bleeding', 'burning', 'silenced'] : undefined,
                usableInCombat: op.consumableEffect.usableInCombat ?? true,
                usableOutOfCombat: op.consumableEffect.usableOutOfCombat ?? true,
              }
            : undefined,
        };
        nextDynamicItems.push(itemDef);
        next = { ...next, dynamicItems: nextDynamicItems, nextIdCounter: next.nextIdCounter + 1 };
      }
      const qty = Math.max(1, Math.min(20, Math.round(op.qty ?? 1)));
      const livePackAfter = mergePack(next);
      const nextInv = addItemToInventory(next.inventory, itemDef.id, qty, livePackAfter);
      const lootHook = applyQuestEventHook(next.bounties, 'onItemLooted', itemDef.id, qty);
      next = { ...next, inventory: nextInv, bounties: lootHook.bounties };
      for (const qm of lootHook.updates) next = appendFeed(next, 'quest', qm, { pills: ['Quest Updated'] });
      appliedNotes.push(`+${qty} ${itemDef.name}`);
    } else if (op.op === 'remove_item') {
      const livePack = mergePack(next);
      const normName = op.name?.trim().toLowerCase();
      const targetItem = livePack.items.find(
        (i) => (op.itemId && i.id === op.itemId) || (normName && i.name.toLowerCase() === normName),
      );
      const itemId = targetItem?.id ?? op.itemId;
      if (!itemId) {
        warnings.push('Skipped remove_item (item not found)');
        continue;
      }
      const qty = Math.max(1, Math.min(20, Math.round(op.qty ?? 1)));
      const rem = removeItemFromInventory(next.inventory, itemId, qty);
      if (!rem.ok) {
        warnings.push(`Skipped remove_item (insufficient ${targetItem?.name ?? itemId})`);
        continue;
      }
      next = { ...next, inventory: rem.inventory };
      appliedNotes.push(`-${qty} ${targetItem?.name ?? itemId}`);
    } else if (op.op === 'adjust_currency') {
      const clamped = Math.max(-500, Math.min(500, Math.round(op.delta)));
      const currShort = ruleset.currencies[0]?.shortLabel ?? 'g';
      const nextVal = Math.max(0, (next.currencies.gold ?? 0) + clamped);
      next = { ...next, currencies: { ...next.currencies, gold: nextVal } };
      appliedNotes.push(`${clamped >= 0 ? `+${clamped}` : clamped}${currShort}${op.reason ? ` (${op.reason})` : ''}`);
    } else if (op.op === 'equip_item') {
      const livePack = mergePack(next);
      const player = next.partyIds.map((id) => next.entities[id]).find((e) => e?.isPlayer);
      const ent = op.entityId ? resolvePresentLivingEntity(next, op.entityId) : player;
      if (!ent || !next.partyIds.includes(ent.id)) {
        warnings.push('Skipped equip_item (party member not found)');
        continue;
      }
      const normName = op.name?.trim().toLowerCase();
      const item = livePack.items.find(
        (i) => (op.itemId && i.id === op.itemId) || (normName && i.name.toLowerCase() === normName),
      );
      if (!item) {
        warnings.push(`Skipped equip_item (item not found)`);
        continue;
      }
      const eqRes = equipItemOnEntity(ent, next.inventory, item.id, ruleset, livePack);
      if (!eqRes.ok) {
        warnings.push(eqRes.message);
        continue;
      }
      next = {
        ...next,
        entities: { ...next.entities, [ent.id]: eqRes.entity },
        inventory: eqRes.inventory,
      };
      appliedNotes.push(`Equipped ${item.name}`);
    } else if (op.op === 'register_shop') {
      const curNode = findWorldNode(pack, next, next.currentNodeId);
      if (!curNode) {
        warnings.push('Skipped register_shop (missing current node)');
        continue;
      }
      const updatedNode: WorldNode = { ...curNode, hasShop: true };
      next = upsertDynamicNode(next, updatedNode);
      const dynItems = [...(next.dynamicItems ?? [])];
      let counter = next.nextIdCounter;
      const stock: { itemId: string; baseQty: number; currentQty: number; priceOverride?: number }[] = [];
      for (const spec of op.items.slice(0, 12)) {
        const livePack = { ...pack, items: [...pack.items, ...dynItems] };
        const normName = spec.name.trim().toLowerCase();
        let def = livePack.items.find(
          (i) => (spec.itemId && i.id === spec.itemId) || i.name.toLowerCase() === normName,
        );
        if (!def) {
          const slug = spec.name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 28) || 'item';
          const newId = spec.itemId?.trim() || `dyn_item_${slug}_${counter++}`;
          const itemType = spec.type ?? (spec.slot ? 'trinket' : 'consumable');
          const clampedMods: Record<string, number> | undefined = spec.statModifiers
            ? Object.fromEntries(
                Object.entries(spec.statModifiers).map(([k, v]) => [k, Math.max(-5, Math.min(20, Math.round(v)))]),
              )
            : undefined;
          def = {
            id: newId,
            name: spec.name.trim(),
            type: itemType,
            rarity: spec.rarity ?? 'common',
            description: spec.description?.trim() || `Sold at ${curNode.name}.`,
            slot: spec.slot || (itemType === 'weapon' || itemType === 'armor' || itemType === 'offhand' || itemType === 'trinket' ? itemType : undefined),
            stackable: itemType === 'consumable' || itemType === 'material',
            maxStack: itemType === 'consumable' || itemType === 'material' ? 99 : 1,
            baseValue: Math.max(1, Math.min(5000, Math.round(spec.baseValue ?? spec.priceOverride ?? 20))),
            statModifiers: clampedMods,
          };
          dynItems.push(def);
        }
        const qty = Math.max(1, Math.min(20, Math.round(spec.qty ?? 3)));
        stock.push({
          itemId: def.id,
          baseQty: qty,
          currentQty: qty,
          priceOverride: spec.priceOverride,
        });
      }
      next = {
        ...next,
        dynamicItems: dynItems,
        shopStock: { ...next.shopStock, [curNode.id]: stock },
        nextIdCounter: counter,
      };
      appliedNotes.push(`Shop opened (${stock.length} items)`);
    } else if (op.op === 'spawn_npc') {
      const curNode = findWorldNode(pack, next, next.currentNodeId);
      if (!curNode) {
        warnings.push('Skipped spawn_npc (missing current node)');
        continue;
      }
      const normName = op.name.trim().toLowerCase();
      const existingIdx = curNode.ambientNpcs.findIndex((a) => a.name.toLowerCase() === normName);
      const ambientNpcs = [...curNode.ambientNpcs];
      if (existingIdx !== -1) {
        const ex = ambientNpcs[existingIdx];
        ambientNpcs[existingIdx] = {
          ...ex,
          blurb: op.blurb.trim() || ex.blurb,
          profile: op.profile ? { ...(ex.profile ?? {}), ...op.profile } : ex.profile,
          dialogueLine: op.dialogueLine?.trim() || ex.dialogueLine,
        };
      } else {
        const ambId = `amb_dyn_${next.nextIdCounter}`;
        ambientNpcs.push({
          id: ambId,
          name: op.name.trim(),
          blurb: op.blurb.trim(),
          profile: op.profile,
          dialogueFlag: `met_${ambId}`,
          dialogueLine: op.dialogueLine?.trim() || undefined,
        });
        next = { ...next, nextIdCounter: next.nextIdCounter + 1 };
      }
      next = upsertDynamicNode(next, { ...curNode, ambientNpcs });
      appliedNotes.push(`NPC present: ${op.name}`);
    } else if (op.op === 'recruit_companion') {
      const livePack = mergePack(next);
      const normName = op.name.trim().toLowerCase();
      const alreadyEnt = Object.values(next.entities).find(
        (e) => (op.entityId && e.id === op.entityId) || e.name.toLowerCase() === normName,
      );
      if (alreadyEnt && !alreadyEnt.isEnemy) {
        if (!next.partyIds.includes(alreadyEnt.id)) {
          const addNow = op.addToParty !== false && next.partyIds.length < 6;
          next = {
            ...next,
            partyIds: addNow ? [...next.partyIds, alreadyEnt.id] : next.partyIds,
            benchedCompanionIds: addNow
              ? next.benchedCompanionIds.filter((id) => id !== alreadyEnt.id)
              : Array.from(new Set([...next.benchedCompanionIds, alreadyEnt.id])),
          };
          appliedNotes.push(`Recruited ${alreadyEnt.name}`);
        }
        continue;
      }
      // Check ambient NPC in current node to promote seamlessly
      const curNode = findWorldNode(pack, next, next.currentNodeId);
      const amb = curNode?.ambientNpcs.find(
        (a) => (op.entityId && a.id === op.entityId) || a.name.toLowerCase() === normName,
      );
      const tracked = amb ? next.ambientNpcState?.[amb.id] : undefined;
      const ambPortrait = amb ? next.portraitOverrides?.[amb.id] : undefined;
      const newId = `npc_rec_${next.nextIdCounter}`;
      const entity = buildRecruitedCompanionEntity({
        id: newId,
        name: op.name.trim(),
        role: op.role ?? 'Support',
        concept: op.blurb?.trim() || amb?.blurb || 'Recruited ally',
        schema: meta.npcSheetSchema ?? [],
        profile: op.profile ?? amb?.profile,
        portraitId: ambPortrait?.portraitId,
        voice: op.voice,
        never: op.never,
        samples: op.samples,
        memoryNotes: tracked?.memoryNotes,
        ruleset,
        pack: livePack,
        level: getPartyAverageLevel(next),
        currentNodeId: next.currentNodeId,
      });
      if (tracked?.affinity !== undefined) entity.affinity = tracked.affinity;
      if (tracked?.mood) entity.mood = tracked.mood;

      const addNow = op.addToParty !== false && next.partyIds.length < 6;
      next = {
        ...next,
        entities: { ...next.entities, [newId]: entity },
        partyIds: addNow ? [...next.partyIds, newId] : next.partyIds,
        benchedCompanionIds: addNow ? next.benchedCompanionIds : [...next.benchedCompanionIds, newId],
        portraitOverrides: ambPortrait
          ? { ...next.portraitOverrides, [newId]: ambPortrait }
          : next.portraitOverrides,
        nextIdCounter: next.nextIdCounter + 1,
      };
      if (amb && curNode) {
        next = upsertDynamicNode(next, {
          ...curNode,
          ambientNpcs: curNode.ambientNpcs.filter((a) => a.id !== amb.id),
        });
      }
      next = appendFeed(next, 'system', `${entity.name} (${entity.role}, Lv ${entity.level}) joined your roster!`, {
        pills: [addNow ? 'Joined Party' : 'Benched'],
      });
      appliedNotes.push(`Recruited ${entity.name}`);
    } else if (op.op === 'leave_party') {
      const normName = op.name?.trim().toLowerCase();
      const ent = Object.values(next.entities).find(
        (e) =>
          !e.isPlayer &&
          next.partyIds.includes(e.id) &&
          (op.entityId ? e.id === op.entityId : normName ? e.name.toLowerCase() === normName : false),
      );
      if (!ent) {
        warnings.push('Skipped leave_party (companion not in party)');
        continue;
      }
      next = {
        ...next,
        partyIds: next.partyIds.filter((id) => id !== ent.id),
        benchedCompanionIds: Array.from(new Set([...next.benchedCompanionIds, ent.id])),
      };
      appliedNotes.push(`${ent.name} left active party`);
    } else if (op.op === 'set_mood') {
      const resolved = resolveEntityOrAmbient(next, op.entityId);
      if (!resolved) {
        warnings.push(`Skipped set_mood (unknown "${op.entityId}")`);
        continue;
      }
      const cleanMood = op.mood.trim().slice(0, 32);
      if (resolved.kind === 'entity') {
        const ent = resolved.entity;
        next = {
          ...next,
          entities: { ...next.entities, [ent.id]: { ...ent, mood: cleanMood } },
        };
      } else {
        const amb = resolved.ambient;
        const curAmb = next.ambientNpcState?.[amb.id] ?? {};
        next = {
          ...next,
          ambientNpcState: {
            ...(next.ambientNpcState ?? {}),
            [amb.id]: { ...curAmb, mood: cleanMood },
          },
        };
      }
      appliedNotes.push(`Mood: ${cleanMood}`);
    } else if (op.op === 'apply_status') {
      const target = resolvePresentLivingEntity(next, op.entityId);
      if (!target) {
        warnings.push(`Skipped apply_status (missing, absent, or dead "${op.entityId}")`);
        continue;
      }
      const normStatus = op.statusKey.trim().toLowerCase();
      const statusDef = ruleset.statusEffects.find(
        (s) => s.key.toLowerCase() === normStatus || s.label.toLowerCase() === normStatus,
      );
      if (!statusDef) {
        warnings.push(`Skipped apply_status (unknown status "${op.statusKey}")`);
        continue;
      }
      const dur = Math.max(1, Math.min(5, Math.round(op.duration ?? statusDef.defaultDuration ?? 2)));
      const applied = applyStatusEffect(target, statusDef.key, dur, 'narrative', ruleset, mergePack(next));
      next = setCombatant(next, applied.entity);
      appliedNotes.push(`${target.name}: +${statusDef.label}(${dur}t)`);
    } else if (op.op === 'clear_status') {
      const target = resolvePresentLivingEntity(next, op.entityId);
      if (!target) {
        warnings.push(`Skipped clear_status (missing, absent, or dead "${op.entityId}")`);
        continue;
      }
      const normStatus = op.statusKey.trim().toLowerCase();
      const statusDef = ruleset.statusEffects.find(
        (s) => s.key.toLowerCase() === normStatus || s.label.toLowerCase() === normStatus,
      );
      const matchKey = statusDef?.key ?? op.statusKey;
      const updated = recalculateEntityDerived(
        { ...target, statuses: target.statuses.filter((s) => s.key.toLowerCase() !== matchKey.toLowerCase()) },
        ruleset,
        mergePack(next),
      );
      next = setCombatant(next, updated);
      appliedNotes.push(`${target.name}: cleared ${statusDef?.label ?? op.statusKey}`);
    } else if (op.op === 'set_flag') {
      const flag = op.flag.trim();
      if (!flag) continue;
      if (isReservedSysFlag(flag)) {
        warnings.push(`Blocked reserved sys_* flag "${flag}"`);
        continue;
      }
      if (!next.dialogueFlags.includes(flag)) {
        next = { ...next, dialogueFlags: [...next.dialogueFlags, flag] };
        const hook = applyQuestEventHook(next.bounties, 'onDialogueFlag', flag, 1);
        next = { ...next, bounties: hook.bounties };
        for (const qm of hook.updates) next = appendFeed(next, 'quest', qm, { pills: ['Quest Updated'] });
      }
      appliedNotes.push(`Flag: ${flag}`);
    } else if (op.op === 'advance_time') {
      const mins = Math.max(5, Math.min(1440, Math.round(op.minutes)));
      const clk = advanceClockMinutes(next, mins, ruleset, mergePack(next));
      next = clk.state;
      for (const m of clk.messages) next = appendFeed(next, 'system', m, { pills: ['Clock Reset'] });
      appliedNotes.push(`+${mins}m`);
    } else if (op.op === 'rest') {
      if (next.combat?.active) {
        warnings.push('Skipped rest (cannot rest during active combat)');
        continue;
      }
      const livePack = mergePack(next);
      const isLong = op.kind === 'long';
      const mins = isLong ? 480 : 60;
      const entities = { ...next.entities };
      for (const id of next.partyIds) {
        const ent = entities[id];
        if (!ent || ent.dead) continue;
        if (isLong) {
          entities[id] = recalculateEntityDerived(
            {
              ...ent,
              downed: false,
              deathSaves: { successes: 0, failures: 0 },
              statuses: [],
              cooldowns: {},
            },
            ruleset,
            livePack,
            { fillPools: true },
          );
        } else {
          const maxHp = ent.derived.max_hp ?? ent.pools.hp;
          const maxMp = ent.derived.max_mp ?? ent.pools.mp;
          entities[id] = {
            ...ent,
            pools: {
              hp: Math.min(maxHp, ent.pools.hp + Math.round(maxHp * 0.4)),
              mp: Math.min(maxMp, ent.pools.mp + Math.round(maxMp * 0.4)),
            },
          };
        }
      }
      const clk = advanceClockMinutes({ ...next, entities }, mins, ruleset, livePack);
      next = clk.state;
      for (const m of clk.messages) next = appendFeed(next, 'system', m, { pills: ['Clock Reset'] });
      appliedNotes.push(isLong ? 'Long rest (full restore)' : 'Short rest (+40% HP/MP)');
    } else if (op.op === 'grant_xp') {
      const livePack = mergePack(next);
      const avgLvl = getPartyAverageLevel(next);
      const mult = op.tier === 'major' ? 150 : op.tier === 'moderate' ? 75 : 30;
      const xpGain =
        op.amount !== undefined && Number.isFinite(op.amount)
          ? Math.max(1, Math.min(2000, Math.round(op.amount)))
          : mult * avgLvl;
      const nextEntities = { ...next.entities };
      const lvlMsgs: string[] = [];
      for (const id of next.partyIds) {
        const ent = nextEntities[id];
        if (!ent || ent.dead) continue;
        const g = grantXp(ent, xpGain, ruleset, livePack);
        const progressed =
          g.leveledUp && !g.entity.isPlayer && (g.entity.buildMode ?? 'auto') === 'auto'
            ? autoInvestSkillPoints(g.entity, ruleset, livePack)
            : g.entity;
        nextEntities[id] = progressed;
        if (g.leveledUp) lvlMsgs.push(`${progressed.name} reached Lv ${progressed.level}!`);
      }
      next = { ...next, entities: nextEntities };
      for (const m of lvlMsgs) next = appendFeed(next, 'system', `⬆ ${m}`, { pills: ['Level Up'] });
      appliedNotes.push(`+${xpGain} XP${op.reason ? ` (${op.reason})` : ''}`);
    } else if (
      op.op === 'adjust_bond' ||
      op.op === 'adjust_life_stat' ||
      op.op === 'adjust_energy_mood' ||
      op.op === 'gift_item' ||
      op.op === 'log_relationship_milestone' ||
      op.op === 'propose_date' ||
      op.op === 'send_phone_ping' ||
      op.op === 'update_life_profile_discovery'
    ) {
      if ((next.gameMode ?? 'rpg') !== 'slice_of_life' || !next.lifeSim) {
        warnings.push(`Blocked SoL op "${op.op}" in rpg mode`);
        continue;
      }
      const life = next.lifeSim;
      if (op.op === 'adjust_bond') {
        const ent = next.entities[op.entityId];
        if (!ent || ent.isPlayer || ent.relationship?.archived) {
          warnings.push(`Skipped adjust_bond (unknown or archived NPC "${op.entityId}")`);
          continue;
        }
        const clamped = Math.max(-5, Math.min(3, Math.round(op.delta)));
        const rel = ent.relationship ?? createInitialRelationship({ met: true });
        const bRes = applyBondDelta(rel, clamped, {
          pace: life.config.bondPace,
          currentDay: life.day,
          source: 'rp',
        });
        next = {
          ...next,
          entities: { ...next.entities, [ent.id]: { ...ent, relationship: bRes.relationship } },
        };
        appliedNotes.push(`${ent.name} Bond ${bRes.appliedDelta >= 0 ? `+${bRes.appliedDelta}` : bRes.appliedDelta}`);
      } else if (op.op === 'adjust_life_stat') {
        const xpClamped = Math.max(-10, Math.min(25, Math.round(op.xpDelta)));
        const statRes = addLifeStatXp(life.stats, op.stat, xpClamped);
        next = { ...next, lifeSim: { ...life, stats: statRes.stats } };
        appliedNotes.push(`${op.stat} ${xpClamped >= 0 ? `+${xpClamped}` : xpClamped} XP`);
      } else if (op.op === 'adjust_energy_mood') {
        const eDelta = Math.max(-30, Math.min(25, Math.round(op.energyDelta ?? 0)));
        const mDelta = Math.max(-20, Math.min(20, Math.round(op.moodDelta ?? 0)));
        const energy = Math.max(0, Math.min(life.maxEnergy, life.energy + eDelta));
        const mood = Math.max(0, Math.min(100, life.mood + mDelta));
        next = {
          ...next,
          lifeSim: { ...life, energy, mood, condition: computeCondition(mood, energy, life.lateNightFatigue) },
        };
        appliedNotes.push(`En ${eDelta >= 0 ? `+${eDelta}` : eDelta} / Mood ${mDelta >= 0 ? `+${mDelta}` : mDelta}`);
      } else if (op.op === 'gift_item') {
        const ent = next.entities[op.entityId];
        const invIdx = next.inventory.findIndex((e) => e.itemId === op.itemId && e.qty > 0);
        const itemDef = mergePack(next).items.find((i) => i.id === op.itemId);
        if (!ent || ent.isPlayer || ent.relationship?.archived || invIdx === -1 || !itemDef || itemDef.giftable === false) {
          warnings.push(`Skipped gift_item (missing/archived NPC or non-giftable item "${op.itemId}")`);
          continue;
        }
        const gRes = giveGiftToNpc(ent, itemDef, life);
        if (!gRes.ok) {
          warnings.push(gRes.message);
          continue;
        }
        const nextInv = next.inventory
          .map((e, i) => (i === invIdx ? { ...e, qty: e.qty - 1 } : e))
          .filter((e) => e.qty > 0);
        next = {
          ...next,
          inventory: nextInv,
          entities: { ...next.entities, [ent.id]: gRes.entity },
        };
        appliedNotes.push(gRes.message);
      } else if (op.op === 'log_relationship_milestone') {
        const ent = next.entities[op.entityId];
        const cleanLabel = op.label.trim().slice(0, 80);
        if (!ent || ent.isPlayer || ent.relationship?.archived || !cleanLabel) continue;
        const rel = ent.relationship ?? createInitialRelationship({ met: true });
        next = {
          ...next,
          entities: {
            ...next.entities,
            [ent.id]: {
              ...ent,
              relationship: {
                ...rel,
                milestones: [
                  ...(rel.milestones ?? []),
                  { id: `ms_rp_${next.nextIdCounter}`, tier: rel.tier, day: life.day, label: cleanLabel },
                ],
              },
            },
          },
          nextIdCounter: next.nextIdCounter + 1,
        };
        appliedNotes.push(`Milestone: ${cleanLabel.slice(0, 32)}`);
      } else if (op.op === 'propose_date') {
        const sched = scheduleDate(next, {
          entityId: op.entityId,
          venueNodeId: op.venueNodeId ?? next.currentNodeId,
          day: life.day + Math.max(0, Math.min(14, op.dayOffset ?? 1)),
          slot: op.slot ?? 'evening',
          kind: op.kind ?? 'hangout',
        });
        if (sched.ok) {
          next = sched.state;
          appliedNotes.push(sched.message);
        } else {
          warnings.push(sched.message);
        }
      } else if (op.op === 'send_phone_ping') {
        const ent = next.entities[op.entityId];
        if (!ent || ent.isPlayer || ent.relationship?.archived) {
          warnings.push(`Skipped send_phone_ping (invalid or archived NPC "${op.entityId}")`);
          continue;
        }
        const phone = ensurePhoneState(life);
        const dailyReset = phone.lastPingDay !== life.day;
        const count = dailyReset ? 0 : phone.dailyNpcPingCount;
        if (count >= 2) {
          warnings.push('Skipped send_phone_ping (daily 2-ping cap reached)');
          continue;
        }
        const nextPhone = appendPhoneMessage(
          { ...phone, lastPingDay: life.day, dailyNpcPingCount: count + 1, lastPingByEntity: { ...phone.lastPingByEntity, [op.entityId]: life.day } },
          op.entityId,
          { id: `pm_rp_${next.nextIdCounter}`, sender: 'npc', text: op.text.trim().slice(0, 280), day: life.day, slot: life.slot, timestampLabel: `D${life.day} ${life.slot}` },
          { markUnread: true },
        );
        next = { ...next, nextIdCounter: next.nextIdCounter + 1, lifeSim: { ...life, phone: nextPhone } };
        appliedNotes.push('Phone text received');
      } else if (op.op === 'update_life_profile_discovery') {
        const ent = next.entities[op.entityId];
        const tag = op.tag.trim().toLowerCase();
        if (!ent || ent.isPlayer || ent.relationship?.archived || !tag) continue;
        const rel = ent.relationship ?? createInitialRelationship({ met: true });
        next = {
          ...next,
          entities: {
            ...next.entities,
            [ent.id]: {
              ...ent,
              relationship: {
                ...rel,
                discoveredTags: Array.from(new Set([...(rel.discoveredTags ?? []), tag])),
                discoveredMatrix: { ...(rel.discoveredMatrix ?? {}), [tag]: op.reaction },
              },
            },
          },
        };
        appliedNotes.push(`Discovered #${tag}`);
      }
    } else if (op.op === 'begin_scene' || op.op === 'escalate_intimacy') {
      if ((preTurnSnapshot.gameMode ?? 'rpg') !== 'slice_of_life' || preTurnSnapshot.lifeSim?.config.contentMode !== 'explicit') {
        warnings.push(`Dropped ${op.op} (explicit mode not enabled)`);
        continue;
      }
      const partnerIds =
        op.partnerIds && op.partnerIds.length > 0
          ? op.partnerIds
          : next.lifeSim?.activeScene?.partnerIds ?? [];
      const gate = canGroupBeIntimate(partnerIds, preTurnSnapshot);
      if (!gate.allowed) {
        warnings.push(`Dropped ${op.op} (locked: ${gate.blockedReasons.join(' | ')})`);
        continue;
      }
      const validPresets = new Set<ExplicitPositionPreset>([
        'standing',
        'sitting',
        'missionary',
        'on_top',
        'from_behind',
        'oral',
        'side',
        'custom',
      ]);
      const posRaw = op.position?.trim().toLowerCase();
      const posPreset: ExplicitPositionPreset | undefined = posRaw
        ? (validPresets.has(posRaw as ExplicitPositionPreset) ? (posRaw as ExplicitPositionPreset) : 'custom')
        : undefined;
      const customPos = posPreset === 'custom' && op.position ? op.position.trim().slice(0, 48) : undefined;

      if (op.op === 'begin_scene') {
        if (next.lifeSim?.activeScene) {
          warnings.push('Skipped begin_scene (an explicit scene is already active)');
          continue;
        }
        const created = createActiveExplicitScene(next, partnerIds, {
          tempo: op.tempo,
          position: posPreset,
          customPosition: customPos,
        });
        if (!created.ok) {
          warnings.push(`Dropped begin_scene (${created.reason})`);
          continue;
        }
        next = { ...next, lifeSim: { ...next.lifeSim!, activeScene: created.scene } };
        appliedNotes.push(`Started explicit scene`);
      } else if (next.lifeSim?.activeScene) {
        const cur = next.lifeSim.activeScene;
        const activeGate = canGroupBeIntimate(cur.partnerIds, preTurnSnapshot);
        if (!activeGate.allowed) {
          warnings.push(`Dropped escalate_intimacy (active scene locked: ${activeGate.blockedReasons.join(' | ')})`);
          continue;
        }
        const requestedHeat = op.targetHeat ?? cur.heat;
        const clampedHeat =
          cur.pacing !== 'direct' && requestedHeat > cur.heat + 1
            ? (Math.min(3, cur.heat + 1) as HeatLevel)
            : requestedHeat;
        const nextPosition = posPreset ?? cur.position;
        next = {
          ...next,
          lifeSim: {
            ...next.lifeSim,
            activeScene: {
              ...cur,
              tempo: op.tempo ?? cur.tempo,
              position: nextPosition,
              customPosition: nextPosition === 'custom' ? (customPos ?? cur.customPosition) : undefined,
              heat: clampedHeat,
            },
          },
        };
        appliedNotes.push(`Scene heat ${clampedHeat}/3`);
      } else {
        const created = createActiveExplicitScene(next, partnerIds, {
          tempo: op.tempo,
          position: posPreset,
          customPosition: customPos,
        });
        if (!created.ok) {
          warnings.push(`Dropped escalate_intimacy (${created.reason})`);
          continue;
        }
        next = { ...next, lifeSim: { ...next.lifeSim!, activeScene: created.scene } };
        appliedNotes.push(`Started explicit scene`);
      }
    }
  }

  // Soft non-blocking warning if a locked SoL turn emits heat >= 2 (scoped strictly to active/present non-archived NPCs).
  if (
    (preTurnSnapshot.gameMode ?? 'rpg') === 'slice_of_life' &&
    envelope.heat !== undefined &&
    envelope.heat >= 2
  ) {
    const activeIds = preTurnSnapshot.lifeSim?.activeScene?.partnerIds ?? [];
    const allowed =
      activeIds.length > 0
        ? canGroupBeIntimate(activeIds, preTurnSnapshot).allowed
        : getNpcsAtVenue(preTurnSnapshot, preTurnSnapshot.currentNodeId).some(
            (e) => !e.isPlayer && !e.relationship?.archived && canBeIntimate(e, preTurnSnapshot).allowed,
          );
    if (!allowed) {
      warnings.push(`Turn emitted heat ${envelope.heat} while explicit scene is locked — review or Retry/Edit.`);
    }
  }

  // Apply Codex Ops
  for (const cop of envelope.codex_ops) {
    const res = createCodexEntry(
      next.codex ?? [],
      {
        title: cop.title,
        category: cop.category,
        summary: cop.summary,
        keywords: cop.keywords,
        linkedEntityIds: cop.linkedEntityIds ?? [],
        visibility: cop.visibility ?? 'player',
        pinned: cop.pinned ?? false,
        sourceTurn: meta.turnCountForCodex,
      },
      next.nextIdCounter,
    );
    next = {
      ...next,
      codex: res.entries,
      nextIdCounter: res.nextIdCounter,
    };
    appliedNotes.push(`Codex +${cop.title}`);
  }

  // Normalize Hepburn romaji segments in slice_of_life romaji_en worlds
  const isSolRomaji =
    (next.gameMode ?? 'rpg') === 'slice_of_life' &&
    next.lifeSim?.config.speechLanguage === 'romaji_en';
  const normalizedSegments = isSolRomaji
    ? normalizeRomajiSegments(envelope.segments, {
        speechLanguage: 'romaji_en',
        longVowelStyle: next.lifeSim!.config.longVowelStyle,
      })
    : { segments: envelope.segments, warnings: [] as string[] };
  warnings.push(...normalizedSegments.warnings);

  // Append Segments with speaker mini-portrait metadata, optional romaji & usage pill on the last segment
  normalizedSegments.segments.forEach((seg, idx) => {
    const isLast = idx === normalizedSegments.segments.length - 1;
    if (seg.type === 'speech') {
      const spk = findEntityForSpeaker(next, pack, seg.speakerId, seg.speaker);
      next = appendFeed(next, 'speech', seg.text, {
        speaker: spk
          ? {
              ...spk,
              role: (seg.role as Role) || spk.role,
              emotion: seg.emotion,
            }
          : undefined,
        pills: isLast && appliedNotes.length > 0 ? appliedNotes : undefined,
        usagePill: isLast ? meta.usagePill : undefined,
        inspectorId: isLast ? meta.inspectorId : undefined,
      });
      if (seg.romaji && next.feed.length > 0) {
        const lastIdx = next.feed.length - 1;
        next = {
          ...next,
          feed: next.feed.map((entry, fIdx) =>
            fIdx === lastIdx ? { ...entry, romaji: seg.romaji } : entry,
          ),
        };
      }
    } else {
      next = appendFeed(next, 'narration', seg.text, {
        pills: isLast && appliedNotes.length > 0 ? appliedNotes : undefined,
        usagePill: isLast ? meta.usagePill : undefined,
        inspectorId: isLast ? meta.inspectorId : undefined,
      });
    }
  });

  if (warnings.length > 0) {
    next = appendFeed(next, 'warning', `⚠ ${warnings.join(' · ')}`, {
      pills: ['Never-Crash Validation'],
    });
  }

  return { state: next, warnings, appliedNotes };
}
