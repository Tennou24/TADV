import { jsonrepair } from 'jsonrepair';
import { z } from 'zod';
import {
  CustomWorldDraft,
  DraftLoreEntry,
  DraftPersonEntry,
  WORLD_MECHANIC_PRESETS,
} from '../data/sandboxWorld';
import { Role, WorldClassDef, WorldRaceDef } from '../types/game';

function parseJsonObject(raw: string): Record<string, unknown> | null {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  let candidate = fenced?.[1]?.trim() ?? trimmed;
  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    candidate = candidate.slice(firstBrace, lastBrace + 1);
  }
  try {
    const parsed = JSON.parse(candidate);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    try {
      const repaired = JSON.parse(jsonrepair(candidate));
      return repaired && typeof repaired === 'object' && !Array.isArray(repaired)
        ? (repaired as Record<string, unknown>)
        : null;
    } catch {
      return null;
    }
  }
}

const VALID_ROLES = new Set<Role>(['Tank', 'Healer', 'DPS', 'Support', 'NPC', 'Merchant', 'Mob']);

function safeRole(raw: string | undefined, fallback: Role = 'Support'): Role {
  if (!raw) return fallback;
  const match = [...VALID_ROLES].find((r) => r.toLowerCase() === raw.trim().toLowerCase());
  return match ?? fallback;
}

const WorldBuilderPatchSchema = z.object({
  worldName: z.string().optional(),
  genre: z.string().optional(),
  tone: z.string().optional(),
  worldBible: z.string().optional(),
  startingLocationName: z.string().optional(),
  startingRegion: z.string().optional(),
  startingLocationDesc: z.string().optional(),
  startingSafeZone: z.boolean().optional(),
  openingNarration: z.string().optional(),
  loreEntries: z
    .array(
      z.object({
        title: z.string(),
        category: z.enum(['lore', 'location', 'npc', 'faction', 'item', 'rumor', 'event']).optional(),
        summary: z.string(),
        keywords: z.union([z.array(z.string()), z.string()]).optional(),
        pinned: z.boolean().optional(),
      }),
    )
    .optional(),
  races: z
    .array(
      z.object({
        name: z.string(),
        description: z.string().default(''),
        statBonuses: z.record(z.string(), z.number()).optional(),
      }),
    )
    .optional(),
  classes: z
    .array(
      z.object({
        name: z.string(),
        role: z.string().optional(),
        description: z.string().default(''),
        statBonuses: z.record(z.string(), z.number()).optional(),
      }),
    )
    .optional(),
  people: z
    .array(
      z.object({
        name: z.string(),
        kind: z.enum(['companion', 'npc']).optional(),
        role: z.string().optional(),
        blurb: z.string().default(''),
        voice: z.string().optional(),
        never: z.string().optional(),
        samples: z.union([z.array(z.string()), z.string()]).optional(),
      }),
    )
    .optional(),
  exits: z
    .array(
      z.object({
        label: z.string(),
        travelMinutes: z.number().optional(),
        rumorHook: z.string().optional(),
      }),
    )
    .optional(),
  mechanics: z
    .object({
      presetId: z.enum(['classic_fantasy', 'scifi_cyber', 'modern_supernatural', 'custom']).optional(),
      currencyName: z.string().optional(),
      currencyShortLabel: z.string().optional(),
      startingCurrency: z.number().optional(),
      hpLabel: z.string().optional(),
      mpLabel: z.string().optional(),
      attributeLabels: z
        .record(
          z.string(),
          z.object({
            label: z.string(),
            shortLabel: z.string(),
            description: z.string().optional(),
          }),
        )
        .optional(),
    })
    .optional(),
});

export type WorldBuilderPatch = z.infer<typeof WorldBuilderPatchSchema>;

const WORLD_JSON_CONTRACT = `{
  "worldName": "Evocative world title",
  "genre": "e.g. Cyberpunk Noir, Xianxia, Dark Fantasy, Space Opera",
  "tone": "2-4 mood keywords",
  "worldBible": "Concise 2-4 sentence core premise & rules of the setting",
  "startingLocationName": "Name of starting scene",
  "startingRegion": "City, district, or realm",
  "startingLocationDesc": "2-3 atmospheric sentences describing the starting scene",
  "startingSafeZone": true,
  "openingNarration": "Short evocative opening paragraph placing the protagonist in the scene",
  "loreEntries": [
    { "title": "Fact or Faction", "category": "lore|faction|location|rumor|item|event", "summary": "Concise summary", "keywords": ["tag1", "tag2"], "pinned": true }
  ],
  "races": [
    { "name": "Origin / Race name", "description": "1 sentence flavor", "statBonuses": { "int": 1 } }
  ],
  "classes": [
    { "name": "Class / Archetype name", "role": "DPS|Tank|Healer|Support", "description": "1 sentence flavor", "statBonuses": { "dex": 2 } }
  ],
  "people": [
    { "name": "NPC or Companion name", "kind": "npc|companion", "role": "NPC|Tank|Healer|DPS|Support", "blurb": "1 sentence intro", "voice": "Speech cadence", "never": "Anti-bleed guardrail", "samples": ["Short quote 1"] }
  ],
  "exits": [
    { "label": "Uncharted path or district", "travelMinutes": 20, "rumorHook": "Why it's intriguing" }
  ],
  "mechanics": {
    "presetId": "classic_fantasy|scifi_cyber|modern_supernatural|custom",
    "currencyName": "Gold|Credits|Yen|Spirit Stones",
    "currencyShortLabel": "g|cr|$",
    "startingCurrency": 30,
    "hpLabel": "Health|Vitality|Hull",
    "mpLabel": "Focus|Energy|Mana|Qi",
    "attributeLabels": {
      "str": { "label": "...", "shortLabel": "STR" },
      "dex": { "label": "...", "shortLabel": "DEX" },
      "con": { "label": "...", "shortLabel": "CON" },
      "int": { "label": "...", "shortLabel": "INT" },
      "wis": { "label": "...", "shortLabel": "WIS" },
      "cha": { "label": "...", "shortLabel": "CHA" }
    }
  }
}`;

export function buildLoreOrganizerPrompt(messyDump: string, currentDraft: CustomWorldDraft): string {
  return [
    'Organize the user’s raw, unstructured worldbuilding notes into clean structured JSON for a genre-agnostic RPG frontend.',
    'Preserve every specific name, faction, place, race, class, character, and rule the user mentioned. Do NOT invent Oakhaven or unrelated fantasy clichés if the user wrote another genre.',
    'Use stat keys strictly from: str, dex, con, int, wis, cha (small bonuses -1 to +2).',
    currentDraft.worldName ? `Existing world name: ${currentDraft.worldName}` : '',
    '',
    'USER RAW LORE DUMP:',
    messyDump.trim(),
    '',
    'Return STRICT JSON ONLY matching this schema:',
    WORLD_JSON_CONTRACT,
  ]
    .filter(Boolean)
    .join('\n');
}

export function buildWorldAutocompletePrompt(
  idea: string,
  currentDraft: CustomWorldDraft,
  focus: 'all' | 'overview' | 'lore' | 'races_classes' | 'people' | 'mechanics' = 'all',
): string {
  const existingSummary = JSON.stringify(
    {
      worldName: currentDraft.worldName,
      genre: currentDraft.genre,
      tone: currentDraft.tone,
      worldBible: currentDraft.worldBible,
      startingLocationName: currentDraft.startingLocationName,
      startingRegion: currentDraft.startingRegion,
      loreCount: currentDraft.loreEntries.length,
      races: currentDraft.races.map((r) => r.name),
      classes: currentDraft.classes.map((c) => c.name),
      people: currentDraft.people.map((p) => p.name),
    },
    null,
    2,
  );

  const focusInstruction =
    focus === 'all'
      ? 'Fill in any blank or underdeveloped sections (3-5 lore entries, 3-4 races/origins, 3-4 classes/archetypes, 1-2 starting NPCs/companions, 2-3 uncharted exits, and fitting mechanics labels).'
      : `Focus primarily on generating rich entries for the "${focus}" section while staying cohesive with existing details.`;

  return [
    'You are an imaginative genre-agnostic tabletop RPG World Builder.',
    'Expand the user’s concept into cohesive, original structured JSON. Keep everything consistent with the user’s genre and existing fields.',
    focusInstruction,
    'Use stat keys strictly from: str, dex, con, int, wis, cha (bonuses -1 to +2).',
    '',
    'EXISTING DRAFT CONTEXT:',
    existingSummary,
    '',
    idea.trim() ? `USER IDEA / DIRECTION:\n${idea.trim()}` : 'USER IDEA: Expand based on existing draft.',
    '',
    'Return STRICT JSON ONLY matching this schema:',
    WORLD_JSON_CONTRACT,
  ].join('\n');
}

export function parseWorldBuilderJson(
  raw: string,
): { ok: true; patch: WorldBuilderPatch } | { ok: false; error: string } {
  const obj = parseJsonObject(raw);
  if (!obj) return { ok: false, error: 'Could not parse JSON from AI response.' };
  const parsed = WorldBuilderPatchSchema.safeParse(obj);
  if (!parsed.success) {
    return { ok: false, error: 'AI response did not match the World Builder format.' };
  }
  return { ok: true, patch: parsed.data };
}

export function mergeWorldPatchIntoDraft(
  draft: CustomWorldDraft,
  patch: WorldBuilderPatch,
  mode: 'fill_empty' | 'overwrite_present',
): { draft: CustomWorldDraft; summary: string[] } {
  const next: CustomWorldDraft = structuredClone(draft);
  const summary: string[] = [];

  const pickText = (current: string, incoming: string | undefined, label: string): string => {
    if (!incoming?.trim()) return current;
    if (mode === 'fill_empty' && current.trim()) return current;
    summary.push(label);
    return incoming.trim();
  };

  next.worldName = pickText(next.worldName, patch.worldName, 'World Name');
  next.genre = pickText(next.genre, patch.genre, 'Genre');
  next.tone = pickText(next.tone, patch.tone, 'Tone');
  next.worldBible = pickText(next.worldBible, patch.worldBible, 'World Bible');
  next.startingLocationName = pickText(next.startingLocationName, patch.startingLocationName, 'Starting Scene');
  next.startingRegion = pickText(next.startingRegion, patch.startingRegion, 'Starting Region');
  next.startingLocationDesc = pickText(next.startingLocationDesc, patch.startingLocationDesc, 'Scene Description');
  next.openingNarration = pickText(next.openingNarration, patch.openingNarration, 'Opening Narration');

  if (typeof patch.startingSafeZone === 'boolean' && (mode === 'overwrite_present' || !draft.startingLocationName.trim())) {
    next.startingSafeZone = patch.startingSafeZone;
  }

  if (patch.loreEntries && patch.loreEntries.length > 0) {
    const existingTitles = new Set(next.loreEntries.map((e) => e.title.toLowerCase()));
    const incomingLore: DraftLoreEntry[] = patch.loreEntries
      .filter((item) => item.title.trim() && (mode === 'overwrite_present' || !existingTitles.has(item.title.trim().toLowerCase())))
      .map((item, idx) => ({
        id: `lore_${Date.now()}_${idx}`,
        title: item.title.trim(),
        category: item.category ?? 'lore',
        summary: item.summary.trim(),
        keywords: Array.isArray(item.keywords) ? item.keywords.join(', ') : item.keywords ?? '',
        pinned: Boolean(item.pinned),
      }));
    if (incomingLore.length > 0) {
      next.loreEntries = mode === 'overwrite_present' && next.loreEntries.length === 0 ? incomingLore : [...next.loreEntries, ...incomingLore];
      summary.push(`${incomingLore.length} Lore entries`);
    }
  }

  if (patch.races && patch.races.length > 0) {
    const existingNames = new Set(next.races.map((r) => r.name.toLowerCase()));
    const addedRaces: WorldRaceDef[] = patch.races
      .filter((r) => r.name.trim() && !existingNames.has(r.name.trim().toLowerCase()))
      .map((r, idx) => ({
        id: `race_${Date.now()}_${idx}`,
        name: r.name.trim(),
        description: r.description.trim(),
        statBonuses: r.statBonuses,
      }));
    if (addedRaces.length > 0) {
      next.races = [...next.races, ...addedRaces];
      summary.push(`${addedRaces.length} Races/Origins`);
    }
  }

  if (patch.classes && patch.classes.length > 0) {
    const existingNames = new Set(next.classes.map((c) => c.name.toLowerCase()));
    const addedClasses: WorldClassDef[] = patch.classes
      .filter((c) => c.name.trim() && !existingNames.has(c.name.trim().toLowerCase()))
      .map((c, idx) => ({
        id: `cls_${Date.now()}_${idx}`,
        name: c.name.trim(),
        role: safeRole(c.role, 'DPS'),
        description: c.description.trim(),
        statBonuses: c.statBonuses,
      }));
    if (addedClasses.length > 0) {
      next.classes = [...next.classes, ...addedClasses];
      summary.push(`${addedClasses.length} Classes`);
    }
  }

  if (patch.people && patch.people.length > 0) {
    const existingNames = new Set(next.people.map((p) => p.name.toLowerCase()));
    const addedPeople: DraftPersonEntry[] = patch.people
      .filter((p) => p.name.trim() && !existingNames.has(p.name.trim().toLowerCase()))
      .map((p, idx) => ({
        id: `ppl_${Date.now()}_${idx}`,
        name: p.name.trim(),
        kind: p.kind ?? 'npc',
        role: safeRole(p.role, p.kind === 'companion' ? 'Support' : 'NPC'),
        blurb: p.blurb.trim(),
        voice: p.voice?.trim() ?? '',
        never: p.never?.trim() ?? '',
        samples: Array.isArray(p.samples) ? p.samples.join('\n') : p.samples ?? '',
      }));
    if (addedPeople.length > 0) {
      next.people = [...next.people, ...addedPeople];
      summary.push(`${addedPeople.length} People`);
    }
  }

  if (patch.exits && patch.exits.length > 0) {
    const existingLabels = new Set(next.exits.map((e) => e.label.toLowerCase()));
    const addedExits = patch.exits
      .filter((e) => e.label.trim() && !existingLabels.has(e.label.trim().toLowerCase()))
      .map((e, idx) => ({
        id: `exit_${Date.now()}_${idx}`,
        label: e.label.trim(),
        travelMinutes: Math.max(5, Math.round(e.travelMinutes ?? 15)),
        uncharted: true,
        rumorHook: e.rumorHook?.trim() ?? '',
      }));
    if (addedExits.length > 0) {
      next.exits = [...next.exits, ...addedExits];
      summary.push(`${addedExits.length} Paths`);
    }
  }

  if (patch.mechanics) {
    const m = patch.mechanics;
    if (m.presetId) {
      const preset = WORLD_MECHANIC_PRESETS.find((p) => p.id === m.presetId);
      if (preset) {
        next.mechanics.presetId = preset.id;
        next.mechanics.attributeLabels = structuredClone(preset.attributeLabels);
      }
    }
    if (m.currencyName?.trim()) next.mechanics.currencyName = m.currencyName.trim();
    if (m.currencyShortLabel?.trim()) next.mechanics.currencyShortLabel = m.currencyShortLabel.trim();
    if (typeof m.startingCurrency === 'number' && Number.isFinite(m.startingCurrency)) {
      next.mechanics.startingCurrency = Math.max(0, Math.round(m.startingCurrency));
    }
    if (m.hpLabel?.trim()) next.mechanics.hpLabel = m.hpLabel.trim();
    if (m.mpLabel?.trim()) next.mechanics.mpLabel = m.mpLabel.trim();
    if (m.attributeLabels) {
      for (const [key, val] of Object.entries(m.attributeLabels)) {
        if (next.mechanics.attributeLabels[key] && val.label?.trim()) {
          next.mechanics.attributeLabels[key] = {
            label: val.label.trim(),
            shortLabel: val.shortLabel?.trim() || next.mechanics.attributeLabels[key].shortLabel,
            description: val.description?.trim() ?? next.mechanics.attributeLabels[key].description,
          };
        }
      }
    }
    summary.push('Mechanics');
  }

  return { draft: next, summary };
}

const ProtagonistAssistSchema = z.object({
  name: z.string().optional(),
  age: z.string().optional(),
  pronouns: z.string().optional(),
  appearance: z.string().optional(),
  background: z.string().optional(),
  voice: z.string().optional(),
  never: z.string().optional(),
});

export function buildProtagonistAssistPrompt(draft: CustomWorldDraft, hint: string): string {
  return [
    'Generate or polish a protagonist profile matching this RPG world.',
    `World: ${draft.worldName || 'Untitled'} (${draft.genre || 'Custom'}) — ${draft.worldBible || 'No bible yet'}`,
    `Chosen Race/Origin: ${draft.protagonist.race || 'Any'} | Class/Archetype: ${draft.protagonist.className || draft.protagonist.role}`,
    draft.protagonist.name ? `Name: ${draft.protagonist.name}` : '',
    hint.trim() ? `User direction: ${hint.trim()}` : '',
    'Return STRICT JSON ONLY:',
    '{ "name": "...", "age": "...", "pronouns": "...", "appearance": "2 crisp visual sentences (great for portrait prompts)", "background": "2-3 sentence grounded backstory", "voice": "Short speech style", "never": "Anti-bleed guardrail" }',
  ]
    .filter(Boolean)
    .join('\n');
}

export function parseProtagonistAssistJson(
  raw: string,
): { ok: true; data: z.infer<typeof ProtagonistAssistSchema> } | { ok: false; error: string } {
  const obj = parseJsonObject(raw);
  if (!obj) return { ok: false, error: 'Could not parse protagonist JSON.' };
  const parsed = ProtagonistAssistSchema.safeParse(obj);
  if (!parsed.success) return { ok: false, error: 'Protagonist JSON did not match expected fields.' };
  return { ok: true, data: parsed.data };
}
