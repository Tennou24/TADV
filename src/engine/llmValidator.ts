import { jsonrepair } from 'jsonrepair';
import { z } from 'zod';
import {
  Entity,
  GameStateSnapshot,
  Role,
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
import { createCodexEntry } from './codex';
import { applyDiscoverLocation, findWorldNode } from './worldNodes';
import {
  appendFeed,
  executeBoundedAdHocAction,
  getCombatant,
} from './combat';

const SegmentSchema = z.object({
  type: z.enum(['narration', 'speech']),
  text: z.string().min(1),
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
    ambientNpcs: z
      .array(
        z.object({
          name: z.string().min(1),
          blurb: z.string().default('Local figure'),
          dialogueLine: z.string().optional(),
        }),
      )
      .optional(),
  }),
  z.object({ op: z.literal('start_encounter'), mobIds: z.array(z.string()).optional() }),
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
      const res = SegmentSchema.safeParse(obj.segments[i]);
      if (res.success) {
        segments.push(res.data);
      } else {
        warnings.push(`Skipped invalid segment #${i + 1}`);
      }
    }
  }

  const engine_ops: LlmEngineOp[] = [];
  if (Array.isArray(obj.engine_ops)) {
    for (let i = 0; i < obj.engine_ops.length; i++) {
      const res = EngineOpSchema.safeParse(obj.engine_ops[i]);
      if (res.success) {
        engine_ops.push(res.data);
      } else {
        const rawOp = (obj.engine_ops[i] as { op?: string } | null)?.op ?? `#${i + 1}`;
        warnings.push(`Skipped op "${rawOp}"`);
      }
    }
  }

  const codex_ops: LlmCodexOp[] = [];
  if (Array.isArray(obj.codex_ops)) {
    for (let i = 0; i < obj.codex_ops.length; i++) {
      const res = CodexOpSchema.safeParse(obj.codex_ops[i]);
      if (res.success) {
        codex_ops.push(res.data);
      } else {
        warnings.push(`Skipped invalid codex_op #${i + 1}`);
      }
    }
  }

  let roll_request: LlmRollRequest | undefined;
  if (obj.roll_request && typeof obj.roll_request === 'object') {
    const res = RollRequestSchema.safeParse(obj.roll_request);
    if (res.success) {
      roll_request = res.data;
    } else {
      warnings.push('Skipped malformed roll_request');
    }
  }

  const turn_cost = obj.turn_cost === 'action' ? 'action' : 'free';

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
  },
): { state: GameStateSnapshot; warnings: string[]; appliedNotes: string[] } {
  let next = state;
  const warnings: string[] = [...envelope.warnings];
  const appliedNotes: string[] = [];
  const node = findWorldNode(pack, next, next.currentNodeId);
  const presentIds = new Set([
    ...next.partyIds,
    ...(node?.ambientNpcs.map((a) => a.id) ?? []),
  ]);

  // Apply non-dispatch entity/memory/affinity/ad-hoc/discovery ops directly here
  for (const op of envelope.engine_ops) {
    if (op.op === 'discover_location') {
      const res = applyDiscoverLocation(next, pack, {
        name: op.name,
        region: op.region,
        description: op.description,
        mode: op.mode ?? 'rumor',
        safeZone: op.safeZone,
        nodeType: op.nodeType,
        travelMinutes: op.travelMinutes,
        rumorHook: op.rumorHook,
        ambientNpcs: op.ambientNpcs,
      });
      next = res.state;
      if (res.warning) warnings.push(res.warning);
      if (res.entered || res.exitAdded) appliedNotes.push(res.note);
    } else if (op.op === 'ad_hoc_action') {
      const player = next.partyIds.map((id) => next.entities[id]).find((e) => e?.isPlayer);
      const actorId = op.actorId && getCombatant(next, op.actorId) ? op.actorId : player?.id;
      if (!actorId || !next.combat?.active) {
        warnings.push('Skipped ad_hoc_action (not in active combat)');
        continue;
      }
      const res = executeBoundedAdHocAction(
        next,
        actorId,
        op.targetId,
        op.damage,
        op.description,
        op.statusKey,
        op.statusDuration,
        ruleset,
        pack,
      );
      next = res.state;
      warnings.push(...res.clampedNotes);
      appliedNotes.push(`ad_hoc:${op.description}`);
    } else if (op.op === 'grant_affinity') {
      const ent = next.entities[op.entityId];
      if (!ent || !presentIds.has(ent.id)) {
        warnings.push(`Skipped affinity for missing/absent "${op.entityId}"`);
        continue;
      }
      const clamped = Math.max(-5, Math.min(5, Math.round(op.delta)));
      const nextAff = (ent.affinity ?? 0) + clamped;
      next = {
        ...next,
        entities: {
          ...next.entities,
          [ent.id]: { ...ent, affinity: nextAff },
        },
      };
      appliedNotes.push(`${ent.name} bond ${clamped >= 0 ? `+${clamped}` : clamped}`);
    } else if (op.op === 'add_npc_memory') {
      const ent = next.entities[op.entityId];
      if (!ent || !presentIds.has(ent.id)) {
        warnings.push(`Skipped memory for absent NPC "${op.entityId}"`);
        continue;
      }
      const mem = {
        id: `mem_${next.nextIdCounter}`,
        nodeId: next.currentNodeId,
        text: op.note.trim().slice(0, 180),
        day: next.clock.day,
      };
      const updatedNotes = [...(ent.memoryNotes ?? []), mem].slice(-12);
      next = {
        ...next,
        entities: {
          ...next.entities,
          [ent.id]: { ...ent, memoryNotes: updatedNotes },
        },
        nextIdCounter: next.nextIdCounter + 1,
      };
      appliedNotes.push(`Memory logged for ${ent.name}`);
    } else if (op.op === 'adjust_hp' || op.op === 'adjust_mp') {
      const ent = next.entities[op.entityId];
      if (!ent) {
        warnings.push(`Skipped ${op.op} (unknown entity "${op.entityId}")`);
        continue;
      }
      const poolKey = op.op === 'adjust_hp' ? 'hp' : 'mp';
      const maxVal = ent.derived[poolKey === 'hp' ? 'max_hp' : 'max_mp'] ?? 1;
      const cap = Math.max(5, Math.round(maxVal * 0.5));
      const clampedDelta = Math.max(-cap, Math.min(cap, Math.round(op.delta)));
      const nextVal = Math.max(0, Math.min(maxVal, ent.pools[poolKey] + clampedDelta));
      const updated: Entity = {
        ...ent,
        pools: { ...ent.pools, [poolKey]: nextVal },
        downed: poolKey === 'hp' && nextVal <= 0 ? true : poolKey === 'hp' && nextVal > 0 ? false : ent.downed,
      };
      next = { ...next, entities: { ...next.entities, [ent.id]: updated } };
      appliedNotes.push(`${ent.name} ${clampedDelta >= 0 ? `+${clampedDelta}` : clampedDelta} ${poolKey.toUpperCase()}`);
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

  // Append Segments with speaker mini-portrait metadata & usage pill on the last segment
  envelope.segments.forEach((seg, idx) => {
    const isLast = idx === envelope.segments.length - 1;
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
