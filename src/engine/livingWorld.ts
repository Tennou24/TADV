import { jsonrepair } from 'jsonrepair';
import { z } from 'zod';
import {
  Entity,
  FeedEntry,
  GambitRule,
  GameStateSnapshot,
  Role,
  StoryArc,
  StoryArcStage,
  WorldNode,
  WorldPack,
} from '../types/game';
import {
  CompactionDraft,
  NpcSheetFieldDef,
  ProposedCodexFact,
  ProposedMemoryNote,
} from '../types/llm';
import { Ruleset } from '../types/ruleset';
import { recalculateEntityDerived } from './stats';

function parseRepairedJsonObject(raw: string): Record<string, unknown> | null {
  const stripped = raw
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/<thinking>[\s\S]*?<\/thinking>/gi, '')
    .trim();
  if (!stripped) return null;
  const candidates: string[] = [];
  const closedFence = stripped.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (closedFence?.[1]) candidates.push(closedFence[1].trim());
  const openFence = stripped.match(/```(?:json)?\s*([\s\S]*)$/i);
  if (openFence?.[1]) {
    const inner = openFence[1].replace(/```+\s*$/, '').trim();
    if (inner) candidates.push(inner);
  }
  const firstBrace = stripped.indexOf('{');
  const lastBrace = stripped.lastIndexOf('}');
  if (firstBrace >= 0) {
    candidates.push(stripped.slice(firstBrace));
    if (lastBrace > firstBrace) candidates.push(stripped.slice(firstBrace, lastBrace + 1));
  }
  candidates.push(stripped);

  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      try {
        const repaired = JSON.parse(jsonrepair(candidate));
        if (repaired && typeof repaired === 'object' && !Array.isArray(repaired)) {
          return repaired as Record<string, unknown>;
        }
      } catch {
        // try next candidate
      }
    }
  }
  return null;
}

/* ============================================================================
   1. Fog-of-War Edge Expansion
   ============================================================================ */

const ExpandedNodeSchema = z.object({
  name: z.string().min(1),
  region: z.string().min(1).default('Uncharted Reach'),
  description: z.string().min(1),
  safeZone: z.boolean().default(false),
  nodeType: z.enum(['town', 'guild', 'shop', 'field', 'dungeon']).default('dungeon'),
  ambientNpcs: z
    .array(
      z.object({
        id: z.string().optional(),
        name: z.string().min(1),
        blurb: z.string().min(1),
        dialogueLine: z.string().optional(),
      }),
    )
    .default([]),
  encounterMobIds: z.array(z.string()).default([]),
  encounterLabel: z.string().optional(),
  hasChest: z.boolean().optional(),
  rumorHookLabel: z.string().optional(),
  rumorHookText: z.string().optional(),
});

export function buildWorldExpansionPrompt(params: {
  fromNode: WorldNode;
  targetNodeId: string;
  exitLabel: string;
  rumorHook?: string;
  pack: WorldPack;
  worldName?: string;
  genre?: string;
  tone?: string;
  worldBible?: string;
  codexHints?: { title: string; category: string; summary: string }[];
}): string {
  const validMobs = params.pack.mobs.map((m) => `${m.id} (${m.name})`).join(', ');
  const worldLines = [
    params.worldName || params.genre
      ? `World: ${params.worldName || params.pack.name}${params.genre ? ` (${params.genre}${params.tone ? ` · ${params.tone}` : ''})` : ''}`
      : '',
    params.worldBible ? `World Bible: ${params.worldBible.slice(0, 600)}` : '',
  ].filter(Boolean);
  const loreLines = (params.codexHints ?? [])
    .slice(0, 8)
    .map((c) => `- ${c.title} [${c.category}]: ${c.summary.slice(0, 220)}`);

  return [
    `Generate ONE new persistent location expanding "${params.fromNode.name}" (${params.fromNode.region}) via path "${params.exitLabel}" (id: ${params.targetNodeId}).`,
    ...worldLines,
    loreLines.length > 0 ? 'RELEVANT WORLD LORE / CODEX (stay faithful to these names, houses, and places):' : '',
    ...loreLines,
    params.rumorHook ? `Path rumor / description: ${params.rumorHook}` : '',
    validMobs
      ? `Available monster IDs (use only these): ${validMobs}`
      : 'This sandbox world uses narrative encounters — leave encounterMobIds as [] and set hasChest to false.',
    'Return ONLY a single raw JSON object (no markdown fences, no commentary):',
    '{ "name": "...", "region": "...", "description": "2-3 atmospheric sentences", "safeZone": true, "nodeType": "town|guild|shop|field|dungeon", "ambientNpcs": [{"name":"...","blurb":"...","dialogueLine":"..."}], "encounterMobIds": [], "encounterLabel": "...", "hasChest": false, "rumorHookLabel": "optional deeper uncharted path", "rumorHookText": "short hook" }',
  ]
    .filter(Boolean)
    .join('\n');
}

export function parseExpandedNodeJson(
  raw: string,
  params: {
    fromNode: WorldNode;
    targetNodeId: string;
    exitLabel: string;
    pack: WorldPack;
  },
): { ok: true; node: WorldNode } | { ok: false; error: string } {
  const obj = parseRepairedJsonObject(raw);
  if (!obj) return { ok: false, error: 'Could not parse world expansion JSON.' };

  const parsed = ExpandedNodeSchema.safeParse(obj);
  if (!parsed.success) return { ok: false, error: 'World expansion JSON did not match schema.' };

  const d = parsed.data;
  const validMobSet = new Set(params.pack.mobs.map((m) => m.id));
  const safeMobs = d.encounterMobIds.filter((id) => validMobSet.has(id));
  const finalMobs = safeMobs.length > 0 ? safeMobs : !d.safeZone ? [params.pack.mobs[0]?.id].filter(Boolean) : [];

  const exits: WorldNode['exits'] = [
    {
      toNodeId: params.fromNode.id,
      label: params.fromNode.name,
      travelMinutes: 15,
    },
  ];
  if (d.rumorHookLabel && d.rumorHookText) {
    exits.push({
      toNodeId: `${params.targetNodeId}_deep`,
      label: `${d.rumorHookLabel} (Uncharted)`,
      travelMinutes: 20,
      uncharted: true,
      rumorHook: d.rumorHookText,
    });
  }

  const node: WorldNode = {
    id: params.targetNodeId,
    name: d.name,
    region: d.region,
    description: d.description,
    safeZone: d.safeZone,
    nodeType: d.nodeType,
    exits,
    ambientNpcs: d.ambientNpcs.slice(0, 3).map((npc, idx) => ({
      id: npc.id || `amb_${params.targetNodeId}_${idx + 1}`,
      name: npc.name,
      blurb: npc.blurb,
      dialogueFlag: `spoke_${params.targetNodeId}_${idx + 1}`,
      dialogueLine: npc.dialogueLine,
    })),
    encounterTable:
      finalMobs.length > 0
        ? [
            {
              mobIds: finalMobs.slice(0, 3),
              weight: 100,
              label: d.encounterLabel || `${d.name} Guardians`,
            },
          ]
        : [],
    chestLootTableId: d.hasChest ? params.pack.lootTables.find((t) => t.id.includes('chest'))?.id : undefined,
  };

  return { ok: true, node };
}

export function createOfflineExpandedNode(params: {
  fromNode: WorldNode;
  targetNodeId: string;
  exitLabel: string;
  rumorHook?: string;
  pack: WorldPack;
  codexSummary?: string;
}): WorldNode {
  const cleanName = params.exitLabel.replace(/\s*\(Uncharted\)\s*/i, '').trim() || 'Newly Charted Site';
  const isLegacyCavern =
    params.pack.mobs.some((m) => m.id === 'mob_cavern_brute') &&
    (cleanName === 'Collapsed Archway' || params.fromNode.id === 'node_dungeon');

  if (!isLegacyCavern) {
    const desc =
      params.codexSummary?.trim() ||
      params.rumorHook?.trim() ||
      `A newly charted location reached from ${params.fromNode.name}. Describe your first action to bring the scene to life.`;
    return {
      id: params.targetNodeId,
      name: cleanName,
      region: params.fromNode.region || 'Charted Frontier',
      description: desc,
      safeZone: true,
      nodeType: 'field',
      exits: [
        { toNodeId: params.fromNode.id, label: params.fromNode.name, travelMinutes: 15 },
      ],
      ambientNpcs: [],
      encounterTable: [],
    };
  }

  const bruteId = params.pack.mobs.find((m) => m.id === 'mob_cavern_brute')?.id;
  const scoutId = params.pack.mobs.find((m) => m.id === 'mob_goblin_scout')?.id;
  const mobIds = [bruteId, scoutId].filter((x): x is string => Boolean(x));

  return {
    id: params.targetNodeId,
    name: cleanName === 'Collapsed Archway' ? 'Incense Crypt' : cleanName,
    region: 'Under-Roots (Expanded)',
    description:
      params.rumorHook
        ? `Past the rubble: ${params.rumorHook} Cold carved pillars circle a silent stone altar dusted with ash.`
        : 'A newly mapped stone chamber beyond the old archway. Pale braziers flicker against carved frontier murals.',
    safeZone: false,
    nodeType: 'dungeon',
    exits: [
      { toNodeId: params.fromNode.id, label: params.fromNode.name, travelMinutes: 15 },
      {
        toNodeId: `${params.targetNodeId}_vault`,
        label: 'Sealed Reliquary Door (Uncharted)',
        travelMinutes: 20,
        uncharted: true,
        rumorHook: 'Iron runes hum faintly behind the bronze latch — ready for deeper expansion.',
      },
    ],
    ambientNpcs: [
      {
        id: `amb_${params.targetNodeId}_scribe`,
        name: 'Lantern Keeper Vael',
        blurb: 'Huddles beside a brass censer, mapping cracked glyphs.',
        dialogueFlag: `spoke_${params.targetNodeId}_vael`,
        dialogueLine: 'Thought the cavern closed this path years ago. Watch the dust — something heavier wakes below.',
      },
    ],
    encounterTable:
      mobIds.length > 0
        ? [{ mobIds, weight: 100, label: 'Crypt Sentinels' }]
        : [],
    chestLootTableId: params.pack.lootTables.find((t) => t.id.includes('chest'))?.id,
  };
}

/* ============================================================================
   2. Dynamic Story Arcs (Director Beat)
   ============================================================================ */

const DirectorBeatSchema = z.object({
  completed_summary: z.string().min(1),
  consequence_flags: z.record(z.string(), z.string()).default({}),
  arc_completed: z.boolean().default(false),
  next_stage: z
    .object({
      title: z.string().min(1),
      summary: z.string().min(1),
      objective: z.string().min(1),
      resolutionHint: z.string().optional(),
    })
    .nullable()
    .optional(),
});

export function buildDirectorBeatPrompt(arc: StoryArc, resolutionText: string): string {
  return [
    `Advance this multi-part Story Arc Sheet. Return STRICT JSON ONLY.`,
    `ARC: ${arc.title} — ${arc.premise}`,
    `COMPLETED STAGES: ${arc.completedStageSummaries.join(' | ') || '(none)'}`,
    `CONSEQUENCE FLAGS: ${JSON.stringify(arc.consequenceFlags)}`,
    `CURRENT STAGE: ${arc.currentStage?.title ?? ''} — ${arc.currentStage?.objective ?? ''}`,
    `HOW PLAYER RESOLVED IT: ${resolutionText}`,
    'Return JSON:',
    '{ "completed_summary": "1 crisp sentence", "consequence_flags": {"key": "value"}, "arc_completed": false, "next_stage": { "title": "...", "summary": "...", "objective": "single active objective", "resolutionHint": "..." } }',
  ].join('\n');
}

export function parseDirectorBeatJson(
  raw: string,
):
  | {
      ok: true;
      completedSummary: string;
      consequenceFlags: Record<string, string>;
      arcCompleted: boolean;
      nextStage: StoryArcStage | null;
    }
  | { ok: false; error: string } {
  const obj = parseRepairedJsonObject(raw);
  if (!obj) return { ok: false, error: 'Could not parse Director Beat JSON.' };
  const parsed = DirectorBeatSchema.safeParse(obj);
  if (!parsed.success) return { ok: false, error: 'Director Beat JSON did not match schema.' };
  return {
    ok: true,
    completedSummary: parsed.data.completed_summary,
    consequenceFlags: parsed.data.consequence_flags,
    arcCompleted: parsed.data.arc_completed || !parsed.data.next_stage,
    nextStage: parsed.data.arc_completed ? null : parsed.data.next_stage ?? null,
  };
}

export function createOfflineDirectorBeat(
  arc: StoryArc,
  resolutionText: string,
): {
  completedSummary: string;
  consequenceFlags: Record<string, string>;
  arcCompleted: boolean;
  nextStage: StoryArcStage | null;
} {
  const stageNum = arc.completedStageSummaries.length + 1;
  const trimmed = resolutionText.trim() || 'Followed the lead carefully.';
  if (stageNum >= 3) {
    return {
      completedSummary: `Stage ${stageNum} (${arc.currentStage?.title ?? 'Climax'}): ${trimmed}`,
      consequenceFlags: { [`stage_${stageNum}`]: 'resolved' },
      arcCompleted: true,
      nextStage: null,
    };
  }
  return {
    completedSummary: `Stage ${stageNum} (${arc.currentStage?.title ?? 'Chapter'}): ${trimmed}`,
    consequenceFlags: { [`stage_${stageNum}`]: 'resolved' },
    arcCompleted: false,
    nextStage: {
      title: stageNum === 1 ? 'The Trail Deepens' : 'Heart of the Mystery',
      summary: `Your choice ("${trimmed.slice(0, 72)}") opened a new lead in the ongoing story.`,
      objective:
        stageNum === 1
          ? 'Follow the newly uncovered lead to its source.'
          : 'Confront the turning point and decide what happens next.',
      resolutionHint: 'Use the Resolve Stage button once you decide how it plays out.',
    },
  };
}

/* ============================================================================
   3. Tier 2 Companion Recruitment Sheet Generator
   ============================================================================ */

export function buildNpcSheetGenPrompt(params: {
  name: string;
  role: Role;
  concept: string;
  schema: NpcSheetFieldDef[];
}): string {
  const schemaDesc = params.schema
    .map((f) => `"${f.key}": "${f.label} (${f.type}) — ${f.genInstruction || f.defaultValue}"`)
    .join(',\n  ');
  return [
    `Create a Tier 2 RPG Companion sheet for "${params.name}" (Role: ${params.role}). Concept: ${params.concept}.`,
    'Return STRICT JSON ONLY with these fields:',
    `{`,
    `  "blurb": "1 short line",`,
    `  "accentColor": "#hexcolor",`,
    `  ${schemaDesc}`,
    `}`,
  ].join('\n');
}

function getRoleStarterTemplate(role: Role): {
  baseAttributes: Record<string, number>;
  equipment: Record<string, string | null>;
  skillIds: string[];
  gambits: GambitRule[];
  defaultBand: 'Melee' | 'Close' | 'Far';
  accentColor: string;
} {
  if (role === 'Tank') {
    return {
      baseAttributes: { str: 12, dex: 8, int: 7, vit: 14, wis: 9 },
      equipment: { weapon: 'item_iron_blade', offhand: 'item_tower_shield', armor: 'item_chainmail', trinket: null },
      skillIds: ['skill_shield_taunt', 'skill_shield_wall', 'skill_shield_bash'],
      gambits: [
        {
          id: 'g_rec_wall',
          label: 'Guard when HP < 45%',
          enabled: true,
          condition: { type: 'self_hp_below_pct', pct: 45, unlessStatus: 'guarding' },
          action: { type: 'skill', skillId: 'skill_shield_wall', target: 'self' },
        },
        {
          id: 'g_rec_taunt',
          label: 'Taunt unfocused enemy',
          enabled: true,
          condition: { type: 'enemy_not_targeting_self' },
          action: { type: 'skill', skillId: 'skill_shield_taunt', target: 'unfocused_enemy' },
        },
        {
          id: 'g_rec_atk',
          label: 'Attack highest threat enemy',
          enabled: true,
          condition: { type: 'always' },
          action: { type: 'basic_attack', target: 'highest_threat_enemy' },
        },
      ],
      defaultBand: 'Melee',
      accentColor: '#38bdf8',
    };
  }
  if (role === 'Healer' || role === 'Support') {
    return {
      baseAttributes: { str: 7, dex: 10, int: 11, vit: 9, wis: 14 },
      equipment: { weapon: 'item_oak_staff', offhand: null, armor: 'item_padded_leather', trinket: null },
      skillIds: ['skill_mend', 'skill_renew', 'skill_radiant_bolt'],
      gambits: [
        {
          id: 'g_rec_mend',
          label: 'Mend ally < 60% HP',
          enabled: true,
          condition: { type: 'ally_hp_below_pct', pct: 60 },
          action: { type: 'skill', skillId: 'skill_mend', target: 'lowest_ally' },
        },
        {
          id: 'g_rec_bolt',
          label: 'Radiant Bolt fallback',
          enabled: true,
          condition: { type: 'always' },
          action: { type: 'skill', skillId: 'skill_radiant_bolt', target: 'highest_threat_enemy' },
        },
      ],
      defaultBand: 'Far',
      accentColor: '#34d399',
    };
  }
  return {
    baseAttributes: { str: 12, dex: 13, int: 8, vit: 10, wis: 8 },
    equipment: { weapon: 'item_iron_blade', offhand: null, armor: 'item_padded_leather', trinket: null },
    skillIds: ['skill_power_strike', 'skill_aimed_shot', 'skill_battle_focus'],
    gambits: [
      {
        id: 'g_rec_atk',
        label: 'Focus lowest HP enemy',
        enabled: true,
        condition: { type: 'always' },
        action: { type: 'basic_attack', target: 'lowest_hp_enemy' },
      },
    ],
    defaultBand: 'Close',
    accentColor: '#a78bfa',
  };
}

export function buildRecruitedCompanionEntity(params: {
  id: string;
  name: string;
  role: Role;
  concept: string;
  schema: NpcSheetFieldDef[];
  rawJson?: string;
  ruleset: Ruleset;
  pack: WorldPack;
  level: number;
  currentNodeId: string;
}): Entity {
  const tpl = getRoleStarterTemplate(params.role);
  const parsed = params.rawJson ? parseRepairedJsonObject(params.rawJson) : null;
  const customFields: Record<string, string> = {};

  for (const field of params.schema) {
    const rawVal = parsed?.[field.key];
    if (Array.isArray(rawVal)) {
      customFields[field.key] = rawVal.map(String).join(' | ');
    } else if (rawVal !== undefined && rawVal !== null) {
      customFields[field.key] = String(rawVal);
    } else if (field.key === 'voice' && !field.defaultValue) {
      customFields[field.key] = `${params.role} cadence shaped by: ${params.concept.slice(0, 48) || 'frontier grit'}.`;
    } else if (field.key === 'never' && !field.defaultValue) {
      customFields[field.key] = 'Never drops character or echoes another party member’s voice.';
    } else {
      customFields[field.key] = field.defaultValue;
    }
  }

  const samplesRaw = customFields.samples ?? '';
  const entity: Entity = {
    id: params.id,
    name: params.name.trim() || 'New Companion',
    tier: 2,
    role: params.role,
    blurb:
      typeof parsed?.blurb === 'string' && parsed.blurb.trim()
        ? parsed.blurb.trim()
        : params.concept.trim() || `Newly recruited ${params.role}.`,
    monogram: (params.name.trim() || 'N').slice(0, 1).toUpperCase(),
    accentColor:
      typeof parsed?.accentColor === 'string' && /^#[0-9a-f]{3,6}$/i.test(parsed.accentColor)
        ? parsed.accentColor
        : tpl.accentColor,
    level: Math.max(1, params.level),
    xp: 0,
    baseAttributes: tpl.baseAttributes,
    pools: { hp: 1, mp: 0 },
    derived: {},
    equipment: tpl.equipment,
    skillIds: tpl.skillIds,
    cooldowns: {},
    statuses: [],
    gambits: tpl.gambits.map((g, i) => ({ ...g, id: `${params.id}_g_${i}` })),
    defaultBand: tpl.defaultBand,
    downed: false,
    dead: false,
    deathSaves: { successes: 0, failures: 0 },
    locationNodeId: params.currentNodeId,
    affinity: 15,
    voice: customFields.voice,
    never: customFields.never,
    mood: customFields.mood || 'Steady',
    samples: samplesRaw
      ? samplesRaw
          .split('|')
          .map((s) => s.trim())
          .filter(Boolean)
      : [`Ready when you are.`],
    customFields,
    memoryNotes: [],
  };

  return recalculateEntityDerived(entity, params.ruleset, params.pack, { fillPools: true });
}

/* ============================================================================
   4. Manual Compaction + Codex Sweep Checklist
   ============================================================================ */

const CompactionSchema = z.object({
  chapter_summary: z.string().min(1),
  proposed_codex_facts: z
    .array(
      z.object({
        title: z.string().min(1),
        category: z.enum(['lore', 'location', 'npc', 'faction', 'item', 'rumor', 'event']).default('lore'),
        summary: z.string().min(1),
        keywords: z.array(z.string()).default([]),
        linkedEntityIds: z.array(z.string()).default([]),
        visibility: z.enum(['player', 'hidden_gm']).default('player'),
        pinned: z.boolean().default(false),
      }),
    )
    .default([]),
  proposed_npc_memories: z
    .array(
      z.object({
        entityId: z.string().min(1),
        note: z.string().min(1),
      }),
    )
    .default([]),
});

export function buildCompactionPrompt(params: {
  slice: FeedEntry[];
  presentEntities: Entity[];
}): string {
  const transcript = params.slice
    .map((f) => `${f.speaker ? `${f.speaker.name}: ` : `[${f.kind}] `}${f.text}`)
    .join('\n');
  const cast = params.presentEntities.map((e) => `${e.id} (${e.name})`).join(', ');
  return [
    'Summarize these oldest RP log messages into 1 compact chapter bullet + propose durable Codex facts and location-scoped NPC memory notes.',
    `Eligible present NPC IDs: ${cast}`,
    'Return STRICT JSON ONLY:',
    '{ "chapter_summary": "concise 2-4 sentence summary", "proposed_codex_facts": [{"title":"...","category":"lore|location|npc|faction|item|rumor|event","summary":"...","keywords":["..."],"linkedEntityIds":[],"visibility":"player","pinned":false}], "proposed_npc_memories": [{"entityId":"npc_id","note":"short memory"}] }',
    '',
    'MESSAGES TO COMPACT:',
    transcript,
  ].join('\n');
}

export function parseCompactionJson(
  raw: string,
  state: GameStateSnapshot,
  removeCount: number,
  keepCount: number,
): { ok: true; draft: CompactionDraft } | { ok: false; error: string } {
  const obj = parseRepairedJsonObject(raw);
  if (!obj) return { ok: false, error: 'Could not parse compaction JSON.' };
  const parsed = CompactionSchema.safeParse(obj);
  if (!parsed.success) return { ok: false, error: 'Compaction JSON did not match schema.' };

  const proposedCodex: ProposedCodexFact[] = parsed.data.proposed_codex_facts.map((f) => ({
    ...f,
    accepted: true,
  }));
  const proposedMemories: ProposedMemoryNote[] = parsed.data.proposed_npc_memories
    .filter((m) => state.entities[m.entityId])
    .map((m) => ({
      entityId: m.entityId,
      entityName: state.entities[m.entityId].name,
      note: m.note,
      accepted: true,
    }));

  return {
    ok: true,
    draft: {
      removeCount,
      keepCount,
      chapterSummary: parsed.data.chapter_summary,
      proposedCodex,
      proposedMemories,
      usedOfflineFallback: false,
    },
  };
}

export function createOfflineCompactionDraft(
  state: GameStateSnapshot,
  removeCount: number,
  keepCount: number,
): CompactionDraft {
  const slice = state.feed.slice(0, removeCount);
  const keyLines = slice
    .filter((f) => f.kind === 'speech' || f.kind === 'quest' || f.kind === 'loot' || f.kind === 'narration')
    .slice(-6)
    .map((f) => (f.speaker ? `${f.speaker.name}: ${f.text}` : f.text).slice(0, 90));

  const chapterSummary =
    keyLines.length > 0
      ? `Compacted ${removeCount} events (Day ${slice[0]?.timestampDay ?? state.clock.day}): ${keyLines.join(' · ')}`
      : `Compacted ${removeCount} routine log entries on Day ${state.clock.day}.`;

  const speechEntry = slice.find((f) => f.kind === 'speech' && f.speaker);
  const proposedCodex: ProposedCodexFact[] = speechEntry
    ? [
        {
          title: `${speechEntry.speaker!.name} Remark`,
          category: 'npc',
          summary: speechEntry.text.slice(0, 140),
          keywords: [speechEntry.speaker!.name],
          linkedEntityIds: [speechEntry.speaker!.id],
          visibility: 'player',
          pinned: false,
          accepted: false, // unchecked by default for offline heuristic
        },
      ]
    : [];

  return {
    removeCount,
    keepCount,
    chapterSummary,
    proposedCodex,
    proposedMemories: [],
    usedOfflineFallback: true,
  };
}
