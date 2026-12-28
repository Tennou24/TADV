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
import { normalizeContractFields } from './quests';
import { ensureEntitySkillTree } from './skillTree';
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

  const usedNpcIds = new Set<string>();
  const ambientNpcs = d.ambientNpcs.slice(0, 3).map((npc, idx) => {
    const fallbackId = `amb_${params.targetNodeId}_${idx + 1}`;
    const cleanedId = npc.id
      ? npc.id.toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '')
      : '';
    let finalId = cleanedId || fallbackId;
    if (usedNpcIds.has(finalId)) finalId = `${finalId}_${idx + 1}`;
    usedNpcIds.add(finalId);
    return {
      id: finalId,
      name: npc.name,
      blurb: npc.blurb,
      dialogueFlag: `spoke_${params.targetNodeId}_${idx + 1}`,
      dialogueLine: npc.dialogueLine,
    };
  });

  const resolvedChestLootId = d.hasChest
    ? params.pack.lootTables.find(
        (t) => t.id === params.fromNode.chestLootTableId || t.id === 'loot_chest' || t.id.endsWith('_chest'),
      )?.id
    : undefined;

  const node: WorldNode = {
    id: params.targetNodeId,
    name: d.name,
    region: d.region,
    description: d.description,
    safeZone: d.safeZone,
    nodeType: d.nodeType,
    exits,
    ambientNpcs,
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
    chestLootTableId: resolvedChestLootId,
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
    'STYLE RULE: Write all fields in neutral, objective, direct fact-sheet style — no purple prose, metaphors, poetic clichés, or dramatic narration. Use plain, concrete descriptors. Include `bwh` ONLY for female characters (omit otherwise).',
    'Return STRICT JSON ONLY with these fields:',
    `{`,
    `  "blurb": "1 plain factual summary line",`,
    `  "accentColor": "#hexcolor",`,
    `  "profile": { "gender": "Female|Male|Non-binary", "age": "24", "height": "165 cm", "weight": "54 kg", "hairStyle": "...", "hairColor": "...", "eyeColor": "...", "bwh": "86-58-86 cm (female only)", "build": "Slender|Athletic|Average|Stocky", "notableFeatures": "...", "outfit": "..." },`,
    `  ${schemaDesc}`,
    `}`,
  ].join('\n');
}

function getRoleStarterTemplate(role: Role, pack: WorldPack): {
  baseAttributes: Record<string, number>;
  equipment: Record<string, string | null>;
  skillIds: string[];
  gambits: GambitRule[];
  defaultBand: 'Melee' | 'Close' | 'Far';
  accentColor: string;
} {
  const hasSkill = (id: string) => pack.skills.some((s) => s.id === id);
  const hasItem = (id: string) => pack.items.some((i) => i.id === id);
  const eq = (id: string) => (hasItem(id) ? id : null);
  const pickSkill = (preferred: string[], tagFallback?: string) =>
    preferred.find(hasSkill) ?? pack.skills.find((s) => !tagFallback || s.tag === tagFallback)?.id;

  if (role === 'Tank') {
    const taunt = pickSkill(['skill_shield_taunt', 'skill_rally_guard'], 'taunt');
    const wall = pickSkill(['skill_shield_wall'], 'buff');
    const strike = pickSkill(['skill_shield_bash', 'skill_power_strike'], 'attack');
    const skillIds = [taunt, wall, strike].filter((id): id is string => Boolean(id));
    const gambits: GambitRule[] = [];
    if (wall) {
      gambits.push({
        id: 'g_rec_wall',
        label: 'Guard when HP < 45%',
        enabled: true,
        condition: { type: 'self_hp_below_pct', pct: 45, unlessStatus: 'guarding' },
        action: { type: 'skill', skillId: wall, target: 'self' },
      });
    } else {
      gambits.push({
        id: 'g_rec_wall',
        label: 'Guard when HP < 45%',
        enabled: true,
        condition: { type: 'self_hp_below_pct', pct: 45, unlessStatus: 'guarding' },
        action: { type: 'guard' },
      });
    }
    if (taunt) {
      gambits.push({
        id: 'g_rec_taunt',
        label: 'Taunt unfocused enemy',
        enabled: true,
        condition: { type: 'enemy_not_targeting_self' },
        action: { type: 'skill', skillId: taunt, target: 'unfocused_enemy' },
      });
    }
    gambits.push({
      id: 'g_rec_atk',
      label: 'Attack highest threat enemy',
      enabled: true,
      condition: { type: 'always' },
      action: { type: 'basic_attack', target: 'highest_threat_enemy' },
    });
    return {
      baseAttributes: { str: 12, dex: 8, int: 7, vit: 14, wis: 9 },
      equipment: { weapon: eq('item_iron_blade'), offhand: eq('item_tower_shield'), armor: eq('item_chainmail'), trinket: null },
      skillIds,
      gambits,
      defaultBand: 'Melee',
      accentColor: '#38bdf8',
    };
  }
  if (role === 'Healer' || role === 'Support') {
    const mend = pickSkill(['skill_mend'], 'heal');
    const renew = pickSkill(['skill_renew'], 'heal');
    const bolt = pickSkill(['skill_radiant_bolt', 'skill_ranged_burst'], 'attack');
    const skillIds = [mend, renew, bolt].filter((id): id is string => Boolean(id && id !== (id === renew ? mend : '')));
    const uniqueSkills = Array.from(new Set(skillIds));
    const gambits: GambitRule[] = [];
    if (mend) {
      gambits.push({
        id: 'g_rec_mend',
        label: 'Mend ally < 60% HP',
        enabled: true,
        condition: { type: 'ally_hp_below_pct', pct: 60 },
        action: { type: 'skill', skillId: mend, target: 'lowest_ally' },
      });
    }
    if (bolt) {
      gambits.push({
        id: 'g_rec_bolt',
        label: 'Ranged fallback',
        enabled: true,
        condition: { type: 'always' },
        action: { type: 'skill', skillId: bolt, target: 'highest_threat_enemy' },
      });
    } else {
      gambits.push({
        id: 'g_rec_atk',
        label: 'Attack highest threat enemy',
        enabled: true,
        condition: { type: 'always' },
        action: { type: 'basic_attack', target: 'highest_threat_enemy' },
      });
    }
    return {
      baseAttributes: { str: 7, dex: 10, int: 11, vit: 9, wis: 14 },
      equipment: { weapon: eq('item_oak_staff'), offhand: null, armor: eq('item_padded_leather'), trinket: null },
      skillIds: uniqueSkills,
      gambits,
      defaultBand: 'Far',
      accentColor: '#34d399',
    };
  }
  const strike = pickSkill(['skill_power_strike'], 'attack');
  const ranged = pickSkill(['skill_aimed_shot', 'skill_ranged_burst'], 'attack');
  const focus = pickSkill(['skill_battle_focus'], 'buff');
  const uniqueDpsSkills = Array.from(new Set([strike, ranged, focus].filter((id): id is string => Boolean(id))));
  const dpsGambits: GambitRule[] = [];
  if (strike) {
    dpsGambits.push({
      id: 'g_rec_strike',
      label: 'Power strike primary target',
      enabled: true,
      condition: { type: 'always' },
      action: { type: 'skill', skillId: strike, target: 'highest_threat_enemy' },
    });
  }
  dpsGambits.push({
    id: 'g_rec_atk',
    label: 'Focus lowest HP enemy',
    enabled: true,
    condition: { type: 'always' },
    action: { type: 'basic_attack', target: 'lowest_hp_enemy' },
  });
  return {
    baseAttributes: { str: 12, dex: 13, int: 8, vit: 10, wis: 8 },
    equipment: { weapon: eq('item_iron_blade'), offhand: null, armor: eq('item_padded_leather'), trinket: null },
    skillIds: uniqueDpsSkills,
    gambits: dpsGambits,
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
  profile?: import('../types/game').CharacterAppearance;
  portraitId?: string;
  voice?: string;
  never?: string;
  samples?: string[];
  memoryNotes?: { id: string; nodeId: string; text: string; day: number }[];
  ruleset: Ruleset;
  pack: WorldPack;
  level: number;
  currentNodeId: string;
}): Entity {
  const tpl = getRoleStarterTemplate(params.role, params.pack);
  const parsed = params.rawJson ? parseRepairedJsonObject(params.rawJson) : null;
  const customFields: Record<string, string> = {};

  for (const field of params.schema) {
    const rawVal = parsed?.[field.key];
    if (Array.isArray(rawVal)) {
      customFields[field.key] = rawVal.map(String).join(' | ');
    } else if (rawVal !== undefined && rawVal !== null) {
      customFields[field.key] = String(rawVal);
    } else if (field.key === 'voice' && !field.defaultValue) {
      customFields[field.key] = params.voice ?? `${params.role} cadence shaped by: ${params.concept.slice(0, 48) || 'frontier grit'}.`;
    } else if (field.key === 'never' && !field.defaultValue) {
      customFields[field.key] = params.never ?? 'Never drops character or echoes another party member’s voice.';
    } else {
      customFields[field.key] = field.defaultValue;
    }
  }

  let parsedProfile: import('../types/game').CharacterAppearance | undefined;
  if (parsed?.profile && typeof parsed.profile === 'object' && !Array.isArray(parsed.profile)) {
    const pr = parsed.profile as Record<string, unknown>;
    const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
    parsedProfile = {
      ...(str(pr.gender) ? { gender: str(pr.gender) } : {}),
      ...(str(pr.age) ? { age: str(pr.age) } : {}),
      ...(str(pr.height) ? { height: str(pr.height) } : {}),
      ...(str(pr.weight) ? { weight: str(pr.weight) } : {}),
      ...(str(pr.hairStyle) ? { hairStyle: str(pr.hairStyle) } : {}),
      ...(str(pr.hairColor) ? { hairColor: str(pr.hairColor) } : {}),
      ...(str(pr.eyeColor) ? { eyeColor: str(pr.eyeColor) } : {}),
      ...(str(pr.bwh) && (!str(pr.gender) || /\b(female|woman|girl|she\/her|lady)\b/i.test(str(pr.gender)!))
        ? { bwh: str(pr.bwh) }
        : {}),
      ...(str(pr.build) ? { build: str(pr.build) } : {}),
      ...(str(pr.notableFeatures) ? { notableFeatures: str(pr.notableFeatures) } : {}),
      ...(str(pr.outfit) ? { outfit: str(pr.outfit) } : {}),
    };
  }
  const finalProfile = params.profile ? { ...parsedProfile, ...params.profile } : parsedProfile;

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
    age: finalProfile?.age,
    profile: finalProfile && Object.keys(finalProfile).length > 0 ? finalProfile : undefined,
    portraitId: params.portraitId,
    portraitFit: params.portraitId ? 'cover' : undefined,
    monogram: (params.name.trim() || 'N').slice(0, 1).toUpperCase(),
    accentColor:
      typeof parsed?.accentColor === 'string' && /^#[0-9a-f]{3,6}$/i.test(parsed.accentColor)
        ? parsed.accentColor
        : tpl.accentColor,
    level: Math.max(1, params.level),
    xp: 0,
    unspentStatPoints: 0,
    unspentSkillPoints: 1,
    buildMode: 'auto',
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
    voice: params.voice ?? customFields.voice,
    never: params.never ?? customFields.never,
    mood: customFields.mood || 'Steady',
    samples: params.samples?.length
      ? params.samples
      : samplesRaw
        ? samplesRaw
            .split('|')
            .map((s) => s.trim())
            .filter(Boolean)
        : [`Ready when you are.`],
    customFields,
    memoryNotes: params.memoryNotes ? [...params.memoryNotes] : [],
  };

  const withTree = ensureEntitySkillTree(entity);
  return recalculateEntityDerived(withTree, params.ruleset, params.pack, { fillPools: true });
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

/* ============================================================================
   5. On-Demand Arc Hooks & Local Contracts (AI / Offline)
   ============================================================================ */

const ArcHookSchema = z.object({
  title: z.string().min(1),
  premise: z.string().min(1),
  arcType: z.enum(['main', 'companion', 'faction', 'mystery']).default('mystery'),
  stageTitle: z.string().min(1).default('Opening Lead'),
  objective: z.string().min(1),
  resolutionHint: z.string().optional(),
  deadlineDays: z.number().int().min(1).max(60).optional(),
});

export function buildArcHookPrompt(params: {
  state: GameStateSnapshot;
  pack: WorldPack;
  node: WorldNode | null | undefined;
}): string {
  const existingTitles = (params.state.storyArcs ?? []).map((a) => a.title).join(', ') || 'none';
  const npcs = params.node?.ambientNpcs.map((n) => `${n.name} (${n.blurb})`).join('; ') || 'none';
  const codex = (params.state.codex ?? [])
    .slice(0, 6)
    .map((c) => `${c.title}: ${c.summary.slice(0, 120)}`)
    .join('\n');
  return [
    'Generate ONE compelling, grounded Story Arc hook for this campaign. Return STRICT JSON ONLY.',
    `World: ${params.state.campaignName}${params.state.worldConfig?.genre ? ` (${params.state.worldConfig.genre})` : ''}`,
    params.state.worldConfig?.worldBible ? `World Bible: ${params.state.worldConfig.worldBible.slice(0, 500)}` : '',
    `Current Location: ${params.node?.name ?? params.state.currentNodeId} — ${params.node?.description ?? ''}`,
    `Present NPCs: ${npcs}`,
    codex ? `Codex:\n${codex}` : '',
    `Avoid repeating existing arcs: ${existingTitles}`,
    'Return JSON: { "title": "...", "premise": "1-2 direct sentences", "arcType": "main|companion|faction|mystery", "stageTitle": "...", "objective": "single clear objective", "resolutionHint": "optional hint", "deadlineDays": 7 }',
  ]
    .filter(Boolean)
    .join('\n');
}

export function parseArcHookJson(
  raw: string,
  state: GameStateSnapshot,
): { ok: true; arc: StoryArc } | { ok: false; error: string } {
  const obj = parseRepairedJsonObject(raw);
  if (!obj) return { ok: false, error: 'Could not parse arc hook JSON.' };
  const parsed = ArcHookSchema.safeParse(obj);
  if (!parsed.success) return { ok: false, error: 'Arc hook JSON did not match schema.' };
  const d = parsed.data;
  return {
    ok: true,
    arc: {
      id: `arc_${state.nextIdCounter}`,
      title: d.title.trim(),
      premise: d.premise.trim(),
      status: 'active',
      arcType: d.arcType,
      involvedIds: [...state.partyIds],
      completedStageSummaries: [],
      clues: [],
      deadlineDay: d.deadlineDays ? state.clock.day + d.deadlineDays : undefined,
      consequenceFlags: {},
      currentStage: {
        title: d.stageTitle.trim(),
        summary: d.premise.trim(),
        objective: d.objective.trim(),
        resolutionHint: d.resolutionHint?.trim(),
      },
    },
  };
}

export function createOfflineArcHook(
  state: GameStateSnapshot,
  node: WorldNode | null | undefined,
): StoryArc {
  const loc = node?.name ?? 'this district';
  const npc = node?.ambientNpcs[0]?.name;
  const lead = npc ? `Speak with ${npc} in ${loc}` : `Search ${loc} for witnesses or hidden records`;
  return {
    id: `arc_${state.nextIdCounter}`,
    title: `Unresolved Business at ${loc}`,
    premise: `Something unusual stirs beneath routine affairs in ${loc}, leaving small discrepancies that point toward a larger scheme.`,
    status: 'active',
    arcType: 'mystery',
    involvedIds: [...state.partyIds],
    completedStageSummaries: [],
    clues: [],
    consequenceFlags: {},
    currentStage: {
      title: 'Gather the First Lead',
      summary: `Begin asking direct questions around ${loc} to confirm who benefits from the disturbance.`,
      objective: `${lead} and verify the rumor.`,
      resolutionHint: 'Use roleplay or Advance Stage once you uncover the truth.',
    },
  };
}

const LocalContractsSchema = z.object({
  contracts: z
    .array(
      z.object({
        title: z.string().min(1),
        description: z.string().min(1),
        category: z.enum(['hunt', 'investigate', 'deliver', 'escort', 'duel', 'gather']).default('investigate'),
        objectiveType: z
          .enum(['onMobKilled', 'onEnemyKeywordKilled', 'onItemLooted', 'onNodeEntered', 'onDialogueFlag', 'onMilestone'])
          .default('onMilestone'),
        targetLabel: z.string().min(1),
        matchKeywords: z.array(z.string()).default([]),
        requiredCount: z.number().int().min(1).max(10).default(1),
        difficulty: z.enum(['minor', 'standard', 'major', 'elite']).default('standard'),
        giverName: z.string().optional(),
        expiresInDays: z.number().int().min(1).max(30).optional(),
      }),
    )
    .min(1),
});

export function buildLocalContractsPrompt(params: {
  state: GameStateSnapshot;
  node: WorldNode | null | undefined;
}): string {
  const npcs = params.node?.ambientNpcs.map((n) => n.name).join(', ') || 'locals';
  const existing = (params.state.bounties ?? []).map((q) => q.title).join(', ') || 'none';
  return [
    `Generate 3 grounded local contracts/bounties available at "${params.node?.name ?? params.state.currentNodeId}". Return STRICT JSON ONLY.`,
    `World: ${params.state.campaignName}${params.state.worldConfig?.genre ? ` (${params.state.worldConfig.genre})` : ''}`,
    `Present NPCs: ${npcs}`,
    `Avoid repeating: ${existing}`,
    'Do NOT invent currency/XP numbers — the engine computes them from difficulty.',
    'Return JSON: { "contracts": [ { "title": "...", "description": "1-2 direct sentences", "category": "hunt|investigate|deliver|escort|duel|gather", "objectiveType": "onEnemyKeywordKilled|onMilestone", "targetLabel": "...", "matchKeywords": ["keyword"], "requiredCount": 1, "difficulty": "minor|standard|major|elite", "giverName": "optional NPC", "expiresInDays": 5 } ] }',
  ].join('\n');
}

function computeAvgLvl(state: GameStateSnapshot): number {
  const levels = state.partyIds
    .map((id) => state.entities[id]?.level)
    .filter((lvl): lvl is number => typeof lvl === 'number' && lvl > 0);
  if (levels.length === 0) return 1;
  return Math.max(1, Math.round(levels.reduce((sum, l) => sum + l, 0) / levels.length));
}

function contractRewardPreview(avgLevel: number, diff: 'minor' | 'standard' | 'major' | 'elite') {
  const base =
    diff === 'minor'
      ? { g: 25, x: 45 }
      : diff === 'major'
        ? { g: 95, x: 160 }
        : diff === 'elite'
          ? { g: 160, x: 260 }
          : { g: 50, x: 90 };
  const scale = 1 + Math.max(0, avgLevel - 1) * 0.25;
  return {
    rewardGold: Math.max(5, Math.round((base.g * scale) / 5) * 5),
    rewardXp: Math.max(10, Math.round((base.x * scale) / 5) * 5),
  };
}

export function parseLocalContractsJson(
  raw: string,
  state: GameStateSnapshot,
): { ok: true; contracts: import('../types/game').BountyQuest[] } | { ok: false; error: string } {
  const obj = parseRepairedJsonObject(raw);
  if (!obj) return { ok: false, error: 'Could not parse contracts JSON.' };
  const normalizedObj = Array.isArray(obj.contracts)
    ? {
        ...obj,
        contracts: obj.contracts.map((c) =>
          c && typeof c === 'object' && !Array.isArray(c)
            ? normalizeContractFields(c as Record<string, unknown>, 10, 30)
            : c,
        ),
      }
    : obj;
  const parsed = LocalContractsSchema.safeParse(normalizedObj);
  if (!parsed.success) return { ok: false, error: 'Contracts JSON did not match schema.' };
  const avgLvl = computeAvgLvl(state);
  let counter = state.nextIdCounter;
  const contracts: import('../types/game').BountyQuest[] = parsed.data.contracts.slice(0, 4).map((c) => {
    const id = `q_${counter++}`;
    const rewards = contractRewardPreview(avgLvl, c.difficulty);
    const kws = c.matchKeywords.length > 0 ? c.matchKeywords : [c.targetLabel];
    return {
      id,
      templateId: `dyn_${id}`,
      title: c.title.trim(),
      description: c.description.trim(),
      objectiveType: c.objectiveType,
      targetId: kws[0]?.toLowerCase().replace(/[^a-z0-9]+/g, '_') || `target_${id}`,
      targetLabel: c.targetLabel.trim(),
      progress: 0,
      requiredCount: c.requiredCount,
      status: 'available',
      rewardGold: rewards.rewardGold,
      rewardXp: rewards.rewardXp,
      createdDay: state.clock.day,
      difficulty: c.difficulty,
      category: c.category,
      giverName: c.giverName?.trim() || undefined,
      giverNodeId: c.giverName?.trim() ? state.currentNodeId : undefined,
      turnInMode: c.giverName?.trim() ? 'giver_node' : 'anywhere',
      matchKeywords: kws,
      expiresOnDay: c.expiresInDays ? state.clock.day + c.expiresInDays : undefined,
      isDynamic: true,
    };
  });
  return { ok: true, contracts };
}

export function createOfflineLocalContracts(
  state: GameStateSnapshot,
  node: WorldNode | null | undefined,
): import('../types/game').BountyQuest[] {
  const loc = node?.name ?? 'the local area';
  const giver = node?.ambientNpcs[0]?.name;
  const avgLvl = computeAvgLvl(state);
  let counter = state.nextIdCounter;
  const minor = contractRewardPreview(avgLvl, 'minor');
  const standard = contractRewardPreview(avgLvl, 'standard');
  const id1 = `q_${counter++}`;
  const id2 = `q_${counter++}`;
  return [
    {
      id: id1,
      templateId: `dyn_${id1}`,
      title: `Troublemakers near ${loc}`,
      description: `Drive off or defeat hostile scouts harassing traffic around ${loc}.`,
      objectiveType: 'onEnemyKeywordKilled',
      targetId: 'scout',
      targetLabel: 'Defeat hostile raiders or scouts',
      progress: 0,
      requiredCount: 2,
      status: 'available',
      rewardGold: standard.rewardGold,
      rewardXp: standard.rewardXp,
      createdDay: state.clock.day,
      difficulty: 'standard',
      category: 'hunt',
      giverName: giver,
      giverNodeId: giver ? state.currentNodeId : undefined,
      turnInMode: giver ? 'giver_node' : 'anywhere',
      matchKeywords: ['scout', 'raider', 'bandit', 'goblin', 'stalker'],
      expiresOnDay: state.clock.day + 5,
      isDynamic: true,
    },
    {
      id: id2,
      templateId: `dyn_${id2}`,
      title: `Survey ${loc}`,
      description: `Verify rumors and report back on unusual activity around ${loc}.`,
      objectiveType: 'onMilestone',
      targetId: `survey_${state.currentNodeId}`,
      targetLabel: `Confirm what is happening in ${loc}`,
      progress: 0,
      requiredCount: 1,
      status: 'available',
      rewardGold: minor.rewardGold,
      rewardXp: minor.rewardXp,
      createdDay: state.clock.day,
      difficulty: 'minor',
      category: 'investigate',
      giverName: giver,
      giverNodeId: giver ? state.currentNodeId : undefined,
      turnInMode: giver ? 'giver_node' : 'anywhere',
      expiresOnDay: state.clock.day + 4,
      isDynamic: true,
    },
  ];
}
