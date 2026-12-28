import { jsonrepair } from 'jsonrepair';
import {
  createEmptyWorldDraft,
  CustomWorldDraft,
  DraftLoreEntry,
  DraftPersonEntry,
  WORLD_MECHANIC_PRESETS,
} from '../data/sandboxWorld';
import { CharacterAppearance, CodexEntry, Role, WorldClassDef, WorldRaceDef } from '../types/game';
import type { FinishPref, LifeProfile, LifeStatKey, PreferredTempo, Season, SexRoleTag } from '../types/lifeSim';
import { validateAdultAge } from './lifeProfile';

function tryParseObject(text: string): Record<string, unknown> | null {
  const cleaned = text.trim();
  if (!cleaned) return null;
  try {
    const parsed = JSON.parse(cleaned);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    try {
      const repaired = JSON.parse(jsonrepair(cleaned));
      return repaired && typeof repaired === 'object' && !Array.isArray(repaired)
        ? (repaired as Record<string, unknown>)
        : null;
    } catch {
      return null;
    }
  }
}

function stripReasoningTags(raw: string): string {
  // Remove closed <think>...</think> or <thinking>...</thinking> blocks first.
  const stripped = raw
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/<thinking>[\s\S]*?<\/thinking>/gi, '')
    .trim();
  return stripped;
}

function parseJsonObject(raw: string): Record<string, unknown> | null {
  const stripped = stripReasoningTags(raw);
  if (!stripped) return null;

  const candidates: string[] = [];

  // 1. Closed markdown code fence (```json ... ```)
  const closedFence = stripped.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (closedFence?.[1]) {
    candidates.push(closedFence[1].trim());
  }

  // 2. Unclosed markdown code fence (common when response truncates mid-JSON)
  const openFence = stripped.match(/```(?:json)?\s*([\s\S]*)$/i);
  if (openFence?.[1]) {
    const inner = openFence[1].replace(/```+\s*$/, '').trim();
    if (inner) candidates.push(inner);
  }

  // 3. Full slice from first '{' to end (lets jsonrepair close truncated nested braces cleanly!)
  const firstBrace = stripped.indexOf('{');
  const lastBrace = stripped.lastIndexOf('}');
  if (firstBrace >= 0) {
    candidates.push(stripped.slice(firstBrace));
    if (lastBrace > firstBrace) {
      candidates.push(stripped.slice(firstBrace, lastBrace + 1));
    }
  }

  // 4. Raw stripped text as final attempt
  candidates.push(stripped);

  for (const candidate of candidates) {
    const obj = tryParseObject(candidate);
    if (obj) return unwrapNestedPayload(obj);
  }
  return null;
}

function unwrapNestedPayload(obj: Record<string, unknown>, keepProfileWrapper = false): Record<string, unknown> {
  const keys = Object.keys(obj);
  if (keys.length === 1) {
    const singleKey = keys[0];
    const lower = singleKey.toLowerCase();
    const val = obj[singleKey];
    const allowed = keepProfileWrapper
      ? ['world', 'data', 'result', 'worldbuilder', 'world_builder', 'draft', 'protagonist', 'character']
      : ['world', 'data', 'result', 'worldbuilder', 'world_builder', 'draft', 'protagonist', 'character', 'profile'];
    if (
      val &&
      typeof val === 'object' &&
      !Array.isArray(val) &&
      allowed.includes(lower)
    ) {
      return val as Record<string, unknown>;
    }
  }
  return obj;
}

const VALID_ROLES = new Set<Role>(['Tank', 'Healer', 'DPS', 'Support', 'NPC', 'Merchant', 'Mob']);
const VALID_CATEGORIES = new Set<CodexEntry['category']>([
  'lore',
  'location',
  'npc',
  'faction',
  'item',
  'rumor',
  'event',
]);
const VALID_STAT_KEYS = new Set(['str', 'dex', 'int', 'vit', 'wis']);

function normalizeStatKey(rawKey: string): string | null {
  const k = rawKey.trim().toLowerCase();
  if (k === 'con') return 'vit';
  return VALID_STAT_KEYS.has(k) ? k : null;
}

function safeRole(raw: unknown, fallback: Role = 'Support'): Role {
  if (typeof raw !== 'string' || !raw.trim()) return fallback;
  const cleaned = raw.trim().toLowerCase();
  const match = [...VALID_ROLES].find((r) => r.toLowerCase() === cleaned);
  if (match) return match;
  if (cleaned.includes('heal') || cleaned.includes('medic') || cleaned.includes('cleric')) return 'Healer';
  if (cleaned.includes('tank') || cleaned.includes('guard') || cleaned.includes('front')) return 'Tank';
  if (cleaned.includes('dps') || cleaned.includes('damage') || cleaned.includes('striker') || cleaned.includes('fighter')) return 'DPS';
  if (cleaned.includes('shop') || cleaned.includes('vendor') || cleaned.includes('trader') || cleaned.includes('merchant')) return 'Merchant';
  if (cleaned.includes('support') || cleaned.includes('buff') || cleaned.includes('utility') || cleaned.includes('tech')) return 'Support';
  return fallback;
}

function safeCategory(raw: unknown): CodexEntry['category'] {
  if (typeof raw !== 'string' || !raw.trim()) return 'lore';
  const lower = raw.trim().toLowerCase();
  if (VALID_CATEGORIES.has(lower as CodexEntry['category'])) {
    return lower as CodexEntry['category'];
  }
  if (lower.includes('loc') || lower.includes('place') || lower.includes('city') || lower.includes('region')) return 'location';
  if (lower.includes('fac') || lower.includes('guild') || lower.includes('org') || lower.includes('group') || lower.includes('nation')) return 'faction';
  if (lower.includes('char') || lower.includes('person') || lower.includes('people') || lower.includes('npc')) return 'npc';
  if (lower.includes('item') || lower.includes('artifact') || lower.includes('relic') || lower.includes('tech') || lower.includes('weapon')) return 'item';
  if (lower.includes('rumor') || lower.includes('secret') || lower.includes('hook') || lower.includes('mystery')) return 'rumor';
  if (lower.includes('event') || lower.includes('war') || lower.includes('history') || lower.includes('era')) return 'event';
  return 'lore';
}

function asOptionalString(...vals: unknown[]): string | undefined {
  for (const v of vals) {
    if (typeof v === 'string' && v.trim()) return v.trim();
    if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  }
  return undefined;
}

function asOptionalBoolean(...vals: unknown[]): boolean | undefined {
  for (const v of vals) {
    if (typeof v === 'boolean') return v;
    if (typeof v === 'string') {
      const lower = v.trim().toLowerCase();
      if (lower === 'true' || lower === 'yes') return true;
      if (lower === 'false' || lower === 'no') return false;
    }
  }
  return undefined;
}

function asOptionalNumber(...vals: unknown[]): number | undefined {
  for (const v of vals) {
    if (typeof v === 'number' && Number.isFinite(v)) return v;
    if (typeof v === 'string' && v.trim()) {
      const n = Number(v.trim().replace(/^\+/, ''));
      if (Number.isFinite(n)) return n;
    }
  }
  return undefined;
}

function parseStatBonuses(raw: unknown): Record<string, number> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const key = normalizeStatKey(k);
    if (!key) continue;
    const num = asOptionalNumber(v);
    if (num !== undefined) {
      out[key] = Math.max(-3, Math.min(4, Math.round(num)));
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export function isFemaleGenderLabel(gender?: string): boolean {
  if (!gender) return false;
  return /\b(female|woman|girl|she\/her|lady|feminine|femme)\b/i.test(gender);
}

export function parseAppearanceProfile(raw: unknown, fallbackAge?: string): CharacterAppearance | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const r = raw as Record<string, unknown>;
  const gender = asOptionalString(r.gender, r.sex);
  const age = asOptionalString(r.age, fallbackAge);
  const height = asOptionalString(r.height);
  const weight = asOptionalString(r.weight);
  const hairStyle = asOptionalString(r.hairStyle, r.hair_style);
  const hairColor = asOptionalString(r.hairColor, r.hair_color);
  const eyeColor = asOptionalString(r.eyeColor, r.eye_color, r.eyes);
  const rawBwh = asOptionalString(r.bwh, r.BWH, r.measurements);
  const bwh = rawBwh && (!gender || isFemaleGenderLabel(gender)) ? rawBwh : undefined;
  const build = asOptionalString(r.build, r.physique);
  const notableFeatures = asOptionalString(r.notableFeatures, r.notable_features, r.features);
  const outfit = asOptionalString(r.outfit, r.clothing);

  const profile: CharacterAppearance = {
    ...(gender ? { gender } : {}),
    ...(age ? { age } : {}),
    ...(height ? { height } : {}),
    ...(weight ? { weight } : {}),
    ...(hairStyle ? { hairStyle } : {}),
    ...(hairColor ? { hairColor } : {}),
    ...(eyeColor ? { eyeColor } : {}),
    ...(bwh ? { bwh } : {}),
    ...(build ? { build } : {}),
    ...(notableFeatures ? { notableFeatures } : {}),
    ...(outfit ? { outfit } : {}),
  };
  return Object.keys(profile).length > 0 ? profile : undefined;
}

function asStringList(raw: unknown): string[] | undefined {
  if (Array.isArray(raw)) {
    const list = raw
      .map((item) => (typeof item === 'string' ? item.trim() : typeof item === 'number' ? String(item) : ''))
      .filter(Boolean);
    return list.length > 0 ? list : undefined;
  }
  if (typeof raw === 'string' && raw.trim()) {
    return raw
      .split(/[,;\n]/)
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return undefined;
}

export interface WorldBuilderPatch {
  worldName?: string;
  genre?: string;
  tone?: string;
  worldBible?: string;
  startingLocationName?: string;
  startingRegion?: string;
  startingLocationDesc?: string;
  startingSafeZone?: boolean;
  openingNarration?: string;
  loreEntries?: {
    title: string;
    category?: CodexEntry['category'];
    summary: string;
    keywords?: string[];
    pinned?: boolean;
  }[];
  races?: {
    name: string;
    description: string;
    statBonuses?: Record<string, number>;
  }[];
  classes?: {
    name: string;
    role?: string;
    description: string;
    statBonuses?: Record<string, number>;
  }[];
  people?: {
    name: string;
    kind?: 'companion' | 'npc';
    role?: string;
    blurb: string;
    profile?: CharacterAppearance;
    voice?: string;
    never?: string;
    samples?: string[];
  }[];
  exits?: {
    label: string;
    travelMinutes?: number;
    rumorHook?: string;
  }[];
  mechanics?: {
    presetId?: 'classic_fantasy' | 'scifi_cyber' | 'modern_supernatural' | 'custom';
    currencyName?: string;
    currencyShortLabel?: string;
    startingCurrency?: number;
    hpLabel?: string;
    mpLabel?: string;
    attributeLabels?: Record<string, { label: string; shortLabel: string; description?: string }>;
  };
}

function coercePresetId(
  raw: unknown,
): 'classic_fantasy' | 'scifi_cyber' | 'modern_supernatural' | 'custom' | undefined {
  if (typeof raw !== 'string' || !raw.trim()) return undefined;
  const lower = raw.trim().toLowerCase();
  if (lower === 'classic_fantasy' || lower === 'scifi_cyber' || lower === 'modern_supernatural' || lower === 'custom') {
    return lower;
  }
  if (lower.includes('sci') || lower.includes('cyber') || lower.includes('space') || lower.includes('mech')) {
    return 'scifi_cyber';
  }
  if (lower.includes('modern') || lower.includes('urban') || lower.includes('supernatural') || lower.includes('noir')) {
    return 'modern_supernatural';
  }
  if (lower.includes('fantasy') || lower.includes('medieval') || lower.includes('dnd')) {
    return 'classic_fantasy';
  }
  return 'custom';
}

function coerceWorldBuilderPatch(obj: Record<string, unknown>): WorldBuilderPatch {
  const patch: WorldBuilderPatch = {};

  patch.worldName = asOptionalString(obj.worldName, obj.world_name, obj.name, obj.title);
  patch.genre = asOptionalString(obj.genre, obj.setting_genre);
  patch.tone = asOptionalString(obj.tone, obj.mood, obj.vibe);
  patch.worldBible = asOptionalString(obj.worldBible, obj.world_bible, obj.premise, obj.overview, obj.description, obj.summary);
  patch.startingLocationName = asOptionalString(
    obj.startingLocationName,
    obj.starting_location_name,
    obj.startLocationName,
    obj.startingLocation,
  );
  patch.startingRegion = asOptionalString(obj.startingRegion, obj.starting_region, obj.region);
  patch.startingLocationDesc = asOptionalString(
    obj.startingLocationDesc,
    obj.starting_location_desc,
    obj.startingLocationDescription,
    obj.starting_location_description,
  );
  patch.startingSafeZone = asOptionalBoolean(obj.startingSafeZone, obj.starting_safe_zone, obj.safeZone);
  patch.openingNarration = asOptionalString(obj.openingNarration, obj.opening_narration, obj.openingScene, obj.intro);

  const rawLore = obj.loreEntries ?? obj.lore_entries ?? obj.lore ?? obj.codex;
  if (Array.isArray(rawLore)) {
    const loreEntries: NonNullable<WorldBuilderPatch['loreEntries']> = [];
    for (const item of rawLore) {
      if (typeof item === 'string' && item.trim()) {
        loreEntries.push({ title: item.trim().slice(0, 48), category: 'lore', summary: item.trim() });
        continue;
      }
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const title = asOptionalString(rec.title, rec.name);
      const summary = asOptionalString(rec.summary, rec.description, rec.content, rec.text, rec.details) ?? '';
      if (!title && !summary) continue;
      loreEntries.push({
        title: title ?? summary.slice(0, 48),
        category: safeCategory(rec.category ?? rec.type),
        summary: summary || title || '',
        keywords: asStringList(rec.keywords ?? rec.tags),
        pinned: asOptionalBoolean(rec.pinned),
      });
    }
    if (loreEntries.length > 0) patch.loreEntries = loreEntries;
  }

  const rawRaces = obj.races ?? obj.origins ?? obj.species ?? obj.lineages;
  if (Array.isArray(rawRaces)) {
    const races: NonNullable<WorldBuilderPatch['races']> = [];
    for (const item of rawRaces) {
      if (typeof item === 'string' && item.trim()) {
        races.push({ name: item.trim(), description: '' });
        continue;
      }
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const name = asOptionalString(rec.name, rec.title);
      if (!name) continue;
      races.push({
        name,
        description: asOptionalString(rec.description, rec.summary, rec.flavor, rec.blurb) ?? '',
        statBonuses: parseStatBonuses(rec.statBonuses ?? rec.stat_bonuses ?? rec.bonuses),
      });
    }
    if (races.length > 0) patch.races = races;
  }

  const rawClasses = obj.classes ?? obj.archetypes ?? obj.jobs ?? obj.professions;
  if (Array.isArray(rawClasses)) {
    const classes: NonNullable<WorldBuilderPatch['classes']> = [];
    for (const item of rawClasses) {
      if (typeof item === 'string' && item.trim()) {
        classes.push({ name: item.trim(), description: '' });
        continue;
      }
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const name = asOptionalString(rec.name, rec.title);
      if (!name) continue;
      classes.push({
        name,
        role: asOptionalString(rec.role),
        description: asOptionalString(rec.description, rec.summary, rec.flavor, rec.blurb) ?? '',
        statBonuses: parseStatBonuses(rec.statBonuses ?? rec.stat_bonuses ?? rec.bonuses),
      });
    }
    if (classes.length > 0) patch.classes = classes;
  }

  const rawPeople = obj.people ?? obj.npcs ?? obj.characters ?? obj.cast;
  if (Array.isArray(rawPeople)) {
    const people: NonNullable<WorldBuilderPatch['people']> = [];
    for (const item of rawPeople) {
      if (typeof item === 'string' && item.trim()) {
        people.push({ name: item.trim(), kind: 'npc', blurb: '' });
        continue;
      }
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const name = asOptionalString(rec.name, rec.title);
      if (!name) continue;
      const rawKind = asOptionalString(rec.kind, rec.type)?.toLowerCase() ?? '';
      const kind: 'companion' | 'npc' =
        rawKind.includes('comp') || rawKind.includes('party') || rawKind.includes('ally') ? 'companion' : 'npc';
      people.push({
        name,
        kind,
        role: asOptionalString(rec.role),
        blurb: asOptionalString(rec.blurb, rec.description, rec.summary, rec.bio) ?? '',
        profile: parseAppearanceProfile(rec.profile ?? rec.appearance, asOptionalString(rec.age)),
        voice: asOptionalString(rec.voice, rec.speech),
        never: asOptionalString(rec.never, rec.antiPatterns),
        samples: asStringList(rec.samples ?? rec.quotes ?? rec.sampleQuotes),
      });
    }
    if (people.length > 0) patch.people = people;
  }

  const rawExits = obj.exits ?? obj.paths ?? obj.locations ?? obj.destinations;
  if (Array.isArray(rawExits)) {
    const exits: NonNullable<WorldBuilderPatch['exits']> = [];
    for (const item of rawExits) {
      if (typeof item === 'string' && item.trim()) {
        exits.push({ label: item.trim() });
        continue;
      }
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const label = asOptionalString(rec.label, rec.name, rec.title, rec.destination);
      if (!label) continue;
      exits.push({
        label,
        travelMinutes: asOptionalNumber(rec.travelMinutes, rec.travel_minutes, rec.minutes),
        rumorHook: asOptionalString(rec.rumorHook, rec.rumor_hook, rec.hook, rec.description),
      });
    }
    if (exits.length > 0) patch.exits = exits;
  }

  const rawMech = obj.mechanics;
  if (rawMech && typeof rawMech === 'object' && !Array.isArray(rawMech)) {
    const m = rawMech as Record<string, unknown>;
    const mech: NonNullable<WorldBuilderPatch['mechanics']> = {};
    mech.presetId = coercePresetId(m.presetId ?? m.preset_id ?? m.preset);
    mech.currencyName = asOptionalString(m.currencyName, m.currency_name, m.currency);
    mech.currencyShortLabel = asOptionalString(m.currencyShortLabel, m.currency_short_label, m.currencySymbol);
    mech.startingCurrency = asOptionalNumber(m.startingCurrency, m.starting_currency);
    mech.hpLabel = asOptionalString(m.hpLabel, m.hp_label);
    mech.mpLabel = asOptionalString(m.mpLabel, m.mp_label);

    const rawAttrs = m.attributeLabels ?? m.attribute_labels ?? m.attributes;
    if (rawAttrs && typeof rawAttrs === 'object' && !Array.isArray(rawAttrs)) {
      const attrs: Record<string, { label: string; shortLabel: string; description?: string }> = {};
      for (const [k, v] of Object.entries(rawAttrs as Record<string, unknown>)) {
        const key = normalizeStatKey(k);
        if (!key) continue;
        if (typeof v === 'string' && v.trim()) {
          attrs[key] = { label: v.trim(), shortLabel: key.toUpperCase() };
        } else if (v && typeof v === 'object') {
          const rec = v as Record<string, unknown>;
          const label = asOptionalString(rec.label, rec.name);
          if (!label) continue;
          attrs[key] = {
            label,
            shortLabel: asOptionalString(rec.shortLabel, rec.short_label, rec.abbr) ?? key.toUpperCase(),
            description: asOptionalString(rec.description),
          };
        }
      }
      if (Object.keys(attrs).length > 0) mech.attributeLabels = attrs;
    }

    if (Object.values(mech).some((v) => v !== undefined)) {
      patch.mechanics = mech;
    }
  }

  return patch;
}

const ANTI_PROSE_RULE =
  'STYLE RULE: Write all character fields in neutral, objective, direct fact-sheet style — no purple prose, metaphors, poetic clichés, or dramatic narration. Use plain, concrete descriptors. Include `bwh` ONLY for female characters (omit for male/non-binary/unspecified).';

const WORLD_JSON_CONTRACT = `{
  "worldName": "Concise world title",
  "genre": "e.g. Cyberpunk Noir, Xianxia, Dark Fantasy, Space Opera",
  "tone": "2-4 mood keywords",
  "worldBible": "Concise 2-4 sentence core premise & rules of the setting",
  "startingLocationName": "Name of starting scene",
  "startingRegion": "City, district, or realm",
  "startingLocationDesc": "2-3 clear sentences describing the starting scene",
  "startingSafeZone": true,
  "openingNarration": "Short opening paragraph placing the protagonist in the scene",
  "loreEntries": [
    { "title": "Fact or Faction", "category": "lore|faction|location|rumor|item|event", "summary": "Concise summary", "keywords": ["tag1", "tag2"], "pinned": true }
  ],
  "races": [
    { "name": "Origin / Race name", "description": "1 concise sentence", "statBonuses": { "int": 1 } }
  ],
  "classes": [
    { "name": "Class / Archetype name", "role": "DPS|Tank|Healer|Support", "description": "1 concise sentence", "statBonuses": { "dex": 2 } }
  ],
  "people": [
    {
      "name": "NPC or Companion name",
      "kind": "npc|companion",
      "role": "NPC|Tank|Healer|DPS|Support",
      "blurb": "1 plain factual summary line",
      "profile": {
        "gender": "Female|Male|Non-binary",
        "age": "24",
        "height": "165 cm",
        "weight": "54 kg",
        "hairStyle": "Long straight, side bangs",
        "hairColor": "Black",
        "eyeColor": "Emerald green",
        "bwh": "86-58-86 cm (female only, omit otherwise)",
        "build": "Slender|Athletic|Average|Stocky",
        "notableFeatures": "Plain concrete traits",
        "outfit": "Concrete clothing summary"
      },
      "voice": "Plain speech pattern",
      "never": "Direct behavioral rule",
      "samples": ["Short natural quote 1", "Short natural quote 2"]
    }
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
      "int": { "label": "...", "shortLabel": "INT" },
      "vit": { "label": "...", "shortLabel": "VIT" },
      "wis": { "label": "...", "shortLabel": "WIS" }
    }
  }
}`;

export function buildLoreOrganizerPrompt(messyDump: string, currentDraft: CustomWorldDraft): string {
  return [
    'Organize the user’s raw, unstructured worldbuilding notes into clean structured JSON for a genre-agnostic RPG frontend.',
    'Preserve every specific name, faction, house, place, race, class, character, and rule the user mentioned. Do NOT invent Oakhaven or unrelated fantasy clichés if the user wrote another genre.',
    'Give each distinct named House or Faction its own `faction` loreEntry (include its surname/alias in `keywords`), and each distinct named important Location/City/Keep its own `location` loreEntry (include its name in `keywords`). Also include notable nearby destinations in `exits` so they start as tappable uncharted paths.',
    ANTI_PROSE_RULE,
    'Keep each field concise and omit unused fields instead of using null. Use stat keys strictly from: str, dex, int, vit, wis (small bonuses -1 to +2).',
    currentDraft.worldName ? `Existing world name: ${currentDraft.worldName}` : '',
    '',
    'USER RAW LORE DUMP:',
    messyDump.trim(),
    '',
    'Return ONLY a single raw JSON object (no markdown fences, no commentary) matching this schema:',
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
      ? 'Fill in any blank or underdeveloped sections concisely (3-4 lore entries, 3 races/origins, 3 classes/archetypes, 1-2 starting NPCs/companions, 2-3 uncharted exits, and fitting mechanics labels).'
      : `Focus primarily on generating rich, concise entries for the "${focus}" section while staying cohesive with existing details.`;

  return [
    'You are an imaginative genre-agnostic tabletop RPG World Builder.',
    'Expand the user’s concept into cohesive, original structured JSON. Keep everything consistent with the user’s genre and existing fields.',
    focusInstruction,
    ANTI_PROSE_RULE,
    'Keep descriptions crisp (1-2 sentences each) and omit unused fields instead of using null. Use stat keys strictly from: str, dex, int, vit, wis (bonuses -1 to +2).',
    '',
    'EXISTING DRAFT CONTEXT:',
    existingSummary,
    '',
    idea.trim() ? `USER IDEA / DIRECTION:\n${idea.trim()}` : 'USER IDEA: Expand based on existing draft.',
    '',
    'Return ONLY a single raw JSON object (no markdown fences, no commentary) matching this schema:',
    WORLD_JSON_CONTRACT,
  ].join('\n');
}

export function parseWorldBuilderJson(
  raw: string,
  meta?: { finishReason?: string },
): { ok: true; patch: WorldBuilderPatch } | { ok: false; error: string } {
  const obj = parseJsonObject(raw);
  if (!obj) {
    const preview = raw.trim().replace(/\s+/g, ' ').slice(0, 140);
    if (!preview) {
      return {
        ok: false,
        error:
          meta?.finishReason === 'length'
            ? 'AI hit Max Tokens before outputting JSON. Increase Max Tokens in Settings → Narrator (try 2500+) and retry.'
            : 'AI returned an empty response. Check Settings → Narrator (or Usage → Request Inspector) for details.',
      };
    }
    const truncHint =
      meta?.finishReason === 'length'
        ? ' Output was truncated at Max Tokens — increase Max Tokens in Settings → Narrator.'
        : '';
    return {
      ok: false,
      error: `Could not parse JSON from AI response.${truncHint} Preview: "${preview}${raw.trim().length > 140 ? '…' : ''}"`,
    };
  }

  const patch = coerceWorldBuilderPatch(obj);
  const hasAnyField = Object.values(patch).some((v) => v !== undefined);
  if (!hasAnyField) {
    const keys = Object.keys(obj).slice(0, 6).join(', ');
    return {
      ok: false,
      error: `AI returned JSON, but none of the World Builder fields matched (keys found: ${keys || 'none'}).`,
    };
  }
  return { ok: true, patch };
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
    const incomingLore: DraftLoreEntry[] = patch.loreEntries
      .filter((item) => item.title.trim())
      .map((item, idx) => ({
        id: `lore_${Date.now()}_${idx}`,
        title: item.title.trim(),
        category: item.category ?? 'lore',
        summary: item.summary.trim(),
        keywords: Array.isArray(item.keywords) ? item.keywords.join(', ') : '',
        pinned: Boolean(item.pinned),
      }));
    if (incomingLore.length > 0) {
      if (mode === 'overwrite_present') {
        const merged = [...next.loreEntries];
        let changed = 0;
        for (const inc of incomingLore) {
          const idx = merged.findIndex((e) => e.title.toLowerCase() === inc.title.toLowerCase());
          if (idx === -1) {
            merged.push(inc);
            changed += 1;
          } else {
            merged[idx] = { ...merged[idx], ...inc, id: merged[idx].id };
            changed += 1;
          }
        }
        next.loreEntries = merged;
        if (changed > 0) summary.push(`${changed} Lore entries`);
      } else {
        const existingTitles = new Set(next.loreEntries.map((e) => e.title.toLowerCase()));
        const fresh = incomingLore.filter((item) => !existingTitles.has(item.title.toLowerCase()));
        if (fresh.length > 0) {
          next.loreEntries = [...next.loreEntries, ...fresh];
          summary.push(`${fresh.length} Lore entries`);
        }
      }
    }
  }

  if (patch.races && patch.races.length > 0) {
    const mergedRaces = [...next.races];
    let changed = 0;
    patch.races.forEach((r, idx) => {
      if (!r.name.trim()) return;
      const incoming: WorldRaceDef = {
        id: `race_${Date.now()}_${idx}`,
        name: r.name.trim(),
        description: r.description.trim(),
        statBonuses: r.statBonuses,
      };
      const existingIdx = mergedRaces.findIndex((x) => x.name.toLowerCase() === incoming.name.toLowerCase());
      if (existingIdx === -1) {
        mergedRaces.push(incoming);
        changed += 1;
      } else if (mode === 'overwrite_present') {
        mergedRaces[existingIdx] = { ...incoming, id: mergedRaces[existingIdx].id };
        changed += 1;
      }
    });
    if (changed > 0) {
      next.races = mergedRaces;
      summary.push(`${changed} Races/Origins`);
    }
  }

  if (patch.classes && patch.classes.length > 0) {
    const mergedClasses = [...next.classes];
    let changed = 0;
    patch.classes.forEach((c, idx) => {
      if (!c.name.trim()) return;
      const incoming: WorldClassDef = {
        id: `cls_${Date.now()}_${idx}`,
        name: c.name.trim(),
        role: safeRole(c.role, 'DPS'),
        description: c.description.trim(),
        statBonuses: c.statBonuses,
      };
      const existingIdx = mergedClasses.findIndex((x) => x.name.toLowerCase() === incoming.name.toLowerCase());
      if (existingIdx === -1) {
        mergedClasses.push(incoming);
        changed += 1;
      } else if (mode === 'overwrite_present') {
        mergedClasses[existingIdx] = { ...incoming, id: mergedClasses[existingIdx].id };
        changed += 1;
      }
    });
    if (changed > 0) {
      next.classes = mergedClasses;
      summary.push(`${changed} Classes`);
    }
  }

  if (patch.people && patch.people.length > 0) {
    const mergedPeople = [...next.people];
    let changed = 0;
    patch.people.forEach((p, idx) => {
      if (!p.name.trim()) return;
      const incoming: DraftPersonEntry = {
        id: `ppl_${Date.now()}_${idx}`,
        name: p.name.trim(),
        kind: p.kind ?? 'npc',
        role: safeRole(p.role, p.kind === 'companion' ? 'Support' : 'NPC'),
        blurb: p.blurb.trim(),
        profile: p.profile ? { ...p.profile } : undefined,
        voice: p.voice?.trim() ?? '',
        never: p.never?.trim() ?? '',
        samples: Array.isArray(p.samples) ? p.samples.join('\n') : '',
      };
      const existingIdx = mergedPeople.findIndex((x) => x.name.toLowerCase() === incoming.name.toLowerCase());
      if (existingIdx === -1) {
        mergedPeople.push(incoming);
        changed += 1;
      } else if (mode === 'overwrite_present') {
        mergedPeople[existingIdx] = { ...incoming, id: mergedPeople[existingIdx].id };
        changed += 1;
      }
    });
    if (changed > 0) {
      next.people = mergedPeople;
      summary.push(`${changed} People`);
    }
  }

  if (patch.exits && patch.exits.length > 0) {
    const mergedExits = [...next.exits];
    let changed = 0;
    patch.exits.forEach((e, idx) => {
      if (!e.label.trim()) return;
      const incoming = {
        id: `exit_${Date.now()}_${idx}`,
        label: e.label.trim(),
        travelMinutes: Math.max(5, Math.round(e.travelMinutes ?? 15)),
        uncharted: true,
        rumorHook: e.rumorHook?.trim() ?? '',
      };
      const existingIdx = mergedExits.findIndex((x) => x.label.toLowerCase() === incoming.label.toLowerCase());
      if (existingIdx === -1) {
        mergedExits.push(incoming);
        changed += 1;
      } else if (mode === 'overwrite_present') {
        mergedExits[existingIdx] = { ...incoming, id: mergedExits[existingIdx].id };
        changed += 1;
      }
    });
    if (changed > 0) {
      next.exits = mergedExits;
      summary.push(`${changed} Paths`);
    }
  }

  if (patch.mechanics) {
    const m = patch.mechanics;
    const defaultMech = createEmptyWorldDraft().mechanics;
    const canFill = (curVal: string, defVal: string) =>
      mode === 'overwrite_present' || !curVal.trim() || curVal === defVal;
    let mechChanged = false;
    if (m.presetId && canFill(draft.mechanics.presetId, defaultMech.presetId)) {
      const preset = WORLD_MECHANIC_PRESETS.find((p) => p.id === m.presetId);
      if (preset && preset.id !== next.mechanics.presetId) {
        next.mechanics.presetId = preset.id;
        next.mechanics.attributeLabels = structuredClone(preset.attributeLabels);
        mechChanged = true;
      }
    }
    if (m.currencyName?.trim() && canFill(draft.mechanics.currencyName, defaultMech.currencyName)) {
      next.mechanics.currencyName = m.currencyName.trim();
      mechChanged = true;
    }
    if (m.currencyShortLabel?.trim() && canFill(draft.mechanics.currencyShortLabel, defaultMech.currencyShortLabel)) {
      next.mechanics.currencyShortLabel = m.currencyShortLabel.trim();
      mechChanged = true;
    }
    if (typeof m.startingCurrency === 'number' && Number.isFinite(m.startingCurrency) && mode === 'overwrite_present') {
      next.mechanics.startingCurrency = Math.max(0, Math.round(m.startingCurrency));
      mechChanged = true;
    }
    if (m.hpLabel?.trim() && canFill(draft.mechanics.hpLabel, defaultMech.hpLabel)) {
      next.mechanics.hpLabel = m.hpLabel.trim();
      mechChanged = true;
    }
    if (m.mpLabel?.trim() && canFill(draft.mechanics.mpLabel, defaultMech.mpLabel)) {
      next.mechanics.mpLabel = m.mpLabel.trim();
      mechChanged = true;
    }
    if (m.attributeLabels && mode === 'overwrite_present') {
      for (const [key, val] of Object.entries(m.attributeLabels)) {
        if (next.mechanics.attributeLabels[key] && val.label?.trim()) {
          next.mechanics.attributeLabels[key] = {
            label: val.label.trim(),
            shortLabel: val.shortLabel?.trim() || next.mechanics.attributeLabels[key].shortLabel,
            description: val.description?.trim() ?? next.mechanics.attributeLabels[key].description,
          };
          mechChanged = true;
        }
      }
    }
    if (mechChanged) summary.push('Mechanics');
  }

  return { draft: next, summary };
}

export interface ProtagonistAssistPatch {
  name?: string;
  age?: string;
  pronouns?: string;
  appearance?: string;
  profile?: CharacterAppearance;
  background?: string;
  voice?: string;
  never?: string;
  explicitProfile?: Partial<
    Pick<
      LifeProfile,
      | 'preferredTempo'
      | 'turnOns'
      | 'kinkTags'
      | 'dislikes'
      | 'sensitiveSpots'
      | 'anatomy'
      | 'sexRole'
      | 'bedsideVoice'
      | 'sexHabits'
      | 'finishPref'
    >
  >;
}

export function buildProtagonistAssistPrompt(draft: CustomWorldDraft, hint: string): string {
  return [
    'Generate or polish a protagonist fact-sheet matching this RPG world.',
    ANTI_PROSE_RULE,
    `World: ${draft.worldName || 'Untitled'} (${draft.genre || 'Custom'}) — ${draft.worldBible || 'No bible yet'}`,
    `Chosen Race/Origin: ${draft.protagonist.race || 'Any'} | Class/Archetype: ${draft.protagonist.className || draft.protagonist.role}`,
    draft.protagonist.name ? `Name: ${draft.protagonist.name}` : '',
    draft.protagonist.profile?.gender ? `Gender: ${draft.protagonist.profile.gender}` : '',
    hint.trim() ? `User direction: ${hint.trim()}` : '',
    'Return ONLY a single raw JSON object (no markdown fences, no commentary):',
    '{ "name": "...", "age": "23", "pronouns": "...", "profile": { "gender": "Female|Male|Non-binary", "age": "23", "height": "172 cm", "weight": "66 kg", "hairStyle": "...", "hairColor": "...", "eyeColor": "...", "bwh": "88-58-86 cm (female only, omit otherwise)", "build": "Athletic|Slender|Average|Stocky", "notableFeatures": "plain visual traits", "outfit": "plain clothing list" }, "appearance": "1 plain visual summary line", "background": "2 plain factual sentences", "voice": "Plain speech pattern", "never": "Direct behavioral rule" }',
  ]
    .filter(Boolean)
    .join('\n');
}

export function parseProtagonistAssistJson(
  raw: string,
  meta?: { finishReason?: string },
): { ok: true; data: ProtagonistAssistPatch } | { ok: false; error: string } {
  const obj = parseJsonObject(raw);
  if (!obj) {
    const preview = raw.trim().replace(/\s+/g, ' ').slice(0, 120);
    return {
      ok: false,
      error: preview
        ? `Could not parse protagonist JSON.${meta?.finishReason === 'length' ? ' Response hit Max Tokens.' : ''} Preview: "${preview}"`
        : 'AI returned an empty protagonist response. Try increasing Max Tokens in Settings → Narrator.',
    };
  }
  const age = asOptionalString(obj.age);
  const data: ProtagonistAssistPatch = {
    name: asOptionalString(obj.name),
    age,
    pronouns: asOptionalString(obj.pronouns),
    appearance: asOptionalString(obj.appearance, obj.visuals, obj.description),
    profile: parseAppearanceProfile(obj.profile, age),
    background: asOptionalString(obj.background, obj.backstory, obj.bio),
    voice: asOptionalString(obj.voice, obj.speech),
    never: asOptionalString(obj.never, obj.antiPatterns),
  };
  if (!Object.values(data).some((v) => v !== undefined)) {
    return { ok: false, error: 'Protagonist JSON did not contain any recognized character fields.' };
  }
  return { ok: true, data };
}

/**
 * Generates a Slice-of-Life World Builder prompt enforcing adult ages (>= 18),
 * inclusive pronoun presets, jobs, schedules, and gift tags (zero RPG combat stats).
 */
export function buildSolWorldBuilderPrompt(
  idea: string,
  options?: {
    explicitMode?: boolean;
    mode?: 'autocomplete' | 'organize';
    existingDraft?: Pick<CustomWorldDraft, 'worldName' | 'startingLocationName' | 'startingLocationDesc' | 'people' | 'solVenues'>;
  },
): string {
  const mode = options?.mode ?? 'autocomplete';
  const explicitBlock = options?.explicitMode
    ? '\nOPTIONAL EXPLICIT MODE FIELDS (plain fact-sheet only, NO explicit prose/transcripts): include `preferredTempo` ("gentle|steady|rough|any"), `turnOns` (string[]), `kinkTags` (string[]), `dislikes` (string[]), `sensitiveSpots` (string[]), `anatomy` (1 concise factual line), `sexRole` ("switch|dominant|submissive|service|bratty|shy|playful|intense"), `bedsideVoice` (1 short factual line), `sexHabits` (string[]), `finishPref` ("any|inside|pull_out|oral|chest").'
    : '';
  const contextLine = options?.existingDraft
    ? `EXISTING DRAFT: ${JSON.stringify({
        worldName: options.existingDraft.worldName,
        startingLocationName: options.existingDraft.startingLocationName,
        startingLocationDesc: options.existingDraft.startingLocationDesc,
        venues: (options.existingDraft.solVenues ?? []).map((v) => v.name),
        cast: options.existingDraft.people.map((p) => p.name),
      })}`
    : '';
  const modeRule =
    mode === 'organize'
      ? 'Organize the user’s raw neighborhood/character notes into clean JSON, preserving every named venue, character, job, and trait.'
      : 'Expand the user’s concept concisely into 4-6 venues, 3-4 diverse adult residents (18+ ONLY), and 2-3 jobs.';
  return [
    'Generate a grounded Slice-of-Life neighborhood & adult cast (18+ ONLY) in STRICT JSON.',
    modeRule,
    'Every character MUST have an integer `age >= 18`, structured `pronouns` (`she/her`, `he/him`, `they/them`, `she/they`, `he/they`), occupation, birthday (`season` spring|summer|autumn|winter, `day` 1..14), `lovedTags`, `likedTags`, `dislikedTags`, and a full `profile` object (`gender`, `age`, `height`, `weight`, `hairStyle`, `hairColor`, `eyeColor`, `build`, `notableFeatures`, `outfit`, plus `bwh` — REQUIRED when the character is female, omit otherwise).',
    ANTI_PROSE_RULE,
    explicitBlock,
    contextLine,
    'Return ONLY raw JSON:',
    options?.explicitMode
      ? '{ "worldName": "...", "neighborhood": "...", "premise": "...", "venues": [{"id":"...","name":"...","description":"..."}], "cast": [{"name":"...","age":24,"pronouns":"they/them","occupation":"...","bio":"...","voice":"...","profile":{"gender":"Female|Male|Non-binary","age":"24","height":"172 cm","weight":"66 kg","hairStyle":"...","hairColor":"...","eyeColor":"...","bwh":"88-58-86 cm (required if female; omit otherwise)","build":"Athletic|Slender|Average|Stocky","notableFeatures":"plain visual traits","outfit":"plain clothing list"},"lovedTags":["coffee"],"likedTags":["cozy"],"dislikedTags":["fitness"],"birthday":{"season":"spring","day":5},"preferredTempo":"steady","turnOns":["eye_contact"],"kinkTags":["edging"],"dislikes":["choking"],"sensitiveSpots":["neck"],"anatomy":"plain factual line","sexRole":"switch","bedsideVoice":"quiet and direct","sexHabits":["eye_contact"],"finishPref":"any"}], "jobs": [{"title":"...","venueId":"...","statKey":"charm|wit|craft|fitness|empathy","basePay":65}] }'
      : '{ "worldName": "...", "neighborhood": "...", "premise": "...", "venues": [{"id":"...","name":"...","description":"..."}], "cast": [{"name":"...","age":24,"pronouns":"they/them","occupation":"...","bio":"...","voice":"...","profile":{"gender":"Female|Male|Non-binary","age":"24","height":"172 cm","weight":"66 kg","hairStyle":"...","hairColor":"...","eyeColor":"...","bwh":"88-58-86 cm (required if female; omit otherwise)","build":"Athletic|Slender|Average|Stocky","notableFeatures":"plain visual traits","outfit":"plain clothing list"},"lovedTags":["coffee"],"likedTags":["cozy"],"dislikedTags":["fitness"],"birthday":{"season":"spring","day":5}}], "jobs": [{"title":"...","venueId":"...","statKey":"charm|wit|craft|fitness|empathy","basePay":65}] }',
    `${mode === 'organize' ? 'USER RAW NOTES' : 'USER IDEA'}: ${idea.trim() || 'Cozy neighborhood with 4 diverse adult residents.'}`,
  ]
    .filter(Boolean)
    .join('\n');
}

const VALID_SEASONS = new Set<Season>(['spring', 'summer', 'autumn', 'winter']);
const VALID_LIFE_STATS = new Set<LifeStatKey>(['charm', 'wit', 'craft', 'fitness', 'empathy']);
const VALID_TEMPOS = new Set<PreferredTempo>(['any', 'gentle', 'steady', 'rough']);
const VALID_SEX_ROLES = new Set<SexRoleTag>(['switch', 'dominant', 'submissive', 'service', 'bratty', 'shy', 'playful', 'intense']);
const VALID_FINISH_PREFS = new Set<FinishPref>(['any', 'inside', 'pull_out', 'oral', 'chest']);

function parseExplicitProfileFields(rec: Record<string, unknown>): ProtagonistAssistPatch['explicitProfile'] | undefined {
  const tempoRaw = asOptionalString(rec.preferredTempo, rec.preferred_tempo)?.toLowerCase() as PreferredTempo | undefined;
  const roleRaw = asOptionalString(rec.sexRole, rec.sex_role)?.toLowerCase() as SexRoleTag | undefined;
  const finishRaw = asOptionalString(rec.finishPref, rec.finish_pref)?.toLowerCase() as FinishPref | undefined;
  const turnOns = asStringList(rec.turnOns ?? rec.turn_ons);
  const kinkTags = asStringList(rec.kinkTags ?? rec.kink_tags);
  const dislikes = asStringList(rec.dislikes);
  const sensitiveSpots = asStringList(rec.sensitiveSpots ?? rec.sensitive_spots);
  const sexHabits = asStringList(rec.sexHabits ?? rec.sex_habits);
  const anatomy = asOptionalString(rec.anatomy);
  const bedsideVoice = asOptionalString(rec.bedsideVoice, rec.bedside_voice);
  const out: NonNullable<ProtagonistAssistPatch['explicitProfile']> = {
    ...(tempoRaw && VALID_TEMPOS.has(tempoRaw) ? { preferredTempo: tempoRaw } : {}),
    ...(roleRaw && VALID_SEX_ROLES.has(roleRaw) ? { sexRole: roleRaw } : {}),
    ...(finishRaw && VALID_FINISH_PREFS.has(finishRaw) ? { finishPref: finishRaw } : {}),
    ...(turnOns ? { turnOns } : {}),
    ...(kinkTags ? { kinkTags } : {}),
    ...(dislikes ? { dislikes } : {}),
    ...(sensitiveSpots ? { sensitiveSpots } : {}),
    ...(sexHabits ? { sexHabits } : {}),
    ...(anatomy ? { anatomy } : {}),
    ...(bedsideVoice ? { bedsideVoice } : {}),
  };
  return Object.keys(out).length > 0 ? out : undefined;
}

export interface SolWorldBuilderPatch {
  worldName?: string;
  neighborhood?: string;
  premise?: string;
  venues?: { id: string; name: string; description: string }[];
  cast?: {
    name: string;
    age: number;
    pronouns: string;
    occupation?: string;
    bio: string;
    voice?: string;
    profile?: CharacterAppearance;
    lovedTags?: string[];
    likedTags?: string[];
    dislikedTags?: string[];
    birthday?: { season: Season; day: number };
    explicitProfile?: ProtagonistAssistPatch['explicitProfile'];
  }[];
  jobs?: { id: string; title: string; venueId: string; statKey: LifeStatKey; basePay: number }[];
  skippedUnderage?: string[];
}

export function parseSolWorldBuilderJson(
  raw: string,
  meta?: { finishReason?: string; explicitMode?: boolean },
): { ok: true; patch: SolWorldBuilderPatch } | { ok: false; error: string } {
  const obj = parseJsonObject(raw);
  if (!obj) {
    const preview = raw.trim().replace(/\s+/g, ' ').slice(0, 120);
    return {
      ok: false,
      error: preview
        ? `Could not parse SoL JSON.${meta?.finishReason === 'length' ? ' Response hit Max Tokens.' : ''} Preview: "${preview}"`
        : 'AI returned an empty response. Check Settings → Narrator.',
    };
  }
  const patch: SolWorldBuilderPatch = {
    worldName: asOptionalString(obj.worldName, obj.world_name, obj.name),
    neighborhood: asOptionalString(obj.neighborhood, obj.region, obj.startingRegion),
    premise: asOptionalString(obj.premise, obj.worldBible, obj.description, obj.summary),
  };

  if (Array.isArray(obj.venues)) {
    const venues: NonNullable<SolWorldBuilderPatch['venues']> = [];
    const usedIds = new Set<string>(['sol_origin']);
    obj.venues.forEach((v, idx) => {
      if (!v || typeof v !== 'object') return;
      const r = v as Record<string, unknown>;
      const name = asOptionalString(r.name, r.title);
      if (!name) return;
      const baseSlug =
        (asOptionalString(r.id) ?? name)
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '_')
          .replace(/^_+|_+$/g, '') || `venue_${idx + 1}`;
      let slug = baseSlug;
      let suffix = 2;
      while (usedIds.has(slug)) {
        slug = `${baseSlug}_${suffix++}`;
      }
      usedIds.add(slug);
      venues.push({
        id: slug,
        name,
        description: asOptionalString(r.description, r.summary) ?? '',
      });
    });
    if (venues.length > 0) patch.venues = venues;
  }

  const rawCast = obj.cast ?? obj.people ?? obj.characters ?? obj.npcs;
  if (Array.isArray(rawCast)) {
    const cast: NonNullable<SolWorldBuilderPatch['cast']> = [];
    const skippedUnderage: string[] = [];
    for (const item of rawCast) {
      if (!item || typeof item !== 'object') continue;
      const r = item as Record<string, unknown>;
      const name = asOptionalString(r.name, r.title);
      if (!name) continue;
      const ageCheck = validateAdultAge(r.age);
      if (!ageCheck.ok) {
        skippedUnderage.push(name);
        continue;
      }
      const parsedProfile = parseAppearanceProfile(r.profile, String(ageCheck.age));
      if (parsedProfile?.age !== undefined && !validateAdultAge(parsedProfile.age).ok) {
        skippedUnderage.push(name);
        continue;
      }
      const bdayRaw = r.birthday && typeof r.birthday === 'object' ? (r.birthday as Record<string, unknown>) : undefined;
      const seasonStr = bdayRaw ? asOptionalString(bdayRaw.season)?.toLowerCase() : undefined;
      const bdayDay = bdayRaw ? asOptionalNumber(bdayRaw.day) : undefined;
      const birthday =
        seasonStr && VALID_SEASONS.has(seasonStr as Season) && bdayDay !== undefined
          ? { season: seasonStr as Season, day: Math.max(1, Math.min(14, Math.round(bdayDay))) }
          : undefined;
      cast.push({
        name,
        age: ageCheck.age,
        pronouns: asOptionalString(r.pronouns) ?? 'they/them',
        occupation: asOptionalString(r.occupation, r.job),
        bio: asOptionalString(r.bio, r.blurb, r.description) ?? '',
        voice: asOptionalString(r.voice),
        ...(parsedProfile ? { profile: { ...parsedProfile, age: String(ageCheck.age) } } : {}),
        lovedTags: asStringList(r.lovedTags ?? r.loved_tags),
        likedTags: asStringList(r.likedTags ?? r.liked_tags),
        dislikedTags: asStringList(r.dislikedTags ?? r.disliked_tags),
        birthday,
        ...(meta?.explicitMode ? { explicitProfile: parseExplicitProfileFields(r) } : {}),
      });
    }
    if (cast.length > 0) patch.cast = cast;
    if (skippedUnderage.length > 0) patch.skippedUnderage = skippedUnderage;
  }

  if (Array.isArray(obj.jobs)) {
    const jobs: NonNullable<SolWorldBuilderPatch['jobs']> = [];
    const venueIds = new Set((patch.venues ?? []).map((v) => v.id));
    obj.jobs.forEach((j, idx) => {
      if (!j || typeof j !== 'object') return;
      const r = j as Record<string, unknown>;
      const title = asOptionalString(r.title, r.name);
      if (!title) return;
      const statRaw = asOptionalString(r.statKey, r.stat_key, r.stat)?.toLowerCase() as LifeStatKey | undefined;
      const rawVenue = asOptionalString(r.venueId, r.venue_id)
        ?.toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '');
      const resolvedVenue =
        rawVenue && venueIds.has(rawVenue)
          ? rawVenue
          : patch.venues?.[idx % Math.max(1, patch.venues.length)]?.id ?? 'sol_origin';
      const titleSlug = title.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 24) || `job_${idx + 1}`;
      jobs.push({
        id: `sol_job_${titleSlug}_${idx + 1}`,
        title,
        venueId: resolvedVenue,
        statKey: statRaw && VALID_LIFE_STATS.has(statRaw) ? statRaw : 'charm',
        basePay: Math.max(30, Math.min(200, Math.round(asOptionalNumber(r.basePay, r.base_pay) ?? 65))),
      });
    });
    if (jobs.length > 0) patch.jobs = jobs;
  }

  if (!patch.worldName && !patch.neighborhood && !patch.premise && !patch.venues?.length && !patch.cast?.length && !patch.jobs?.length) {
    return {
      ok: false,
      error: patch.skippedUnderage?.length
        ? `Skipped ${patch.skippedUnderage.join(', ')} (under 18 / invalid age). No valid SoL fields matched.`
        : 'AI returned JSON, but none of the Slice-of-Life fields matched.',
    };
  }
  return { ok: true, patch };
}

export function mergeSolWorldPatchIntoDraft(
  draft: CustomWorldDraft,
  patch: SolWorldBuilderPatch,
  mode: 'fill_empty' | 'overwrite_present',
  explicitMode = false,
): { draft: CustomWorldDraft; summary: string[] } {
  const next: CustomWorldDraft = structuredClone(draft);
  const summary: string[] = [];

  const pick = (cur: string, inc: string | undefined, label: string) => {
    if (!inc?.trim()) return cur;
    if (mode === 'fill_empty' && cur.trim()) return cur;
    summary.push(label);
    return inc.trim();
  };

  next.worldName = pick(next.worldName, patch.worldName, 'Town Name');
  next.startingRegion = pick(next.startingRegion, patch.neighborhood, 'Neighborhood');
  next.startingLocationDesc = pick(next.startingLocationDesc, patch.premise, 'Setting');
  if (!next.worldBible.trim() && patch.premise?.trim()) {
    next.worldBible = patch.premise.trim();
  }

  if (patch.venues?.length) {
    const existing = [...(next.solVenues ?? [])];
    let added = 0;
    for (const v of patch.venues) {
      const idx = existing.findIndex((x) => x.name.toLowerCase() === v.name.toLowerCase() || x.id === v.id);
      if (idx === -1) {
        existing.push(v);
        added += 1;
      } else if (mode === 'overwrite_present') {
        existing[idx] = v;
        added += 1;
      }
    }
    next.solVenues = existing;
    if (added > 0) summary.push(`${added} Venues`);
  }

  if (patch.cast?.length) {
    const existing = [...next.people];
    let added = 0;
    patch.cast.forEach((c, idx) => {
      const existingIdx = existing.findIndex((p) => p.name.toLowerCase() === c.name.toLowerCase());
      const prev = existingIdx >= 0 ? existing[existingIdx] : undefined;
      const entry: DraftPersonEntry = {
        id: prev?.id ?? `sol_ppl_${Date.now()}_${idx}`,
        name: c.name,
        kind: 'npc',
        role: 'NPC',
        blurb: c.bio || c.occupation || prev?.blurb || 'Resident',
        // Keep pronouns strictly in lifeMeta.pronouns (never inside profile.gender!).
        profile: { ...(prev?.profile ?? {}), ...(c.profile ?? {}), age: String(c.age) },
        voice: c.voice ?? prev?.voice ?? '',
        never: prev?.never ?? '',
        samples: prev?.samples ?? '',
        portraitId: prev?.portraitId,
        lifeMeta: {
          pronouns: c.pronouns,
          occupation: c.occupation ?? prev?.lifeMeta?.occupation,
          lovedTags: c.lovedTags ?? prev?.lifeMeta?.lovedTags,
          likedTags: c.likedTags ?? prev?.lifeMeta?.likedTags,
          dislikedTags: c.dislikedTags ?? prev?.lifeMeta?.dislikedTags,
          birthday: c.birthday ?? prev?.lifeMeta?.birthday,
          ...(explicitMode
            ? {
                explicitProfile:
                  c.explicitProfile ?? prev?.lifeMeta?.explicitProfile
                    ? { ...(prev?.lifeMeta?.explicitProfile ?? {}), ...(c.explicitProfile ?? {}) }
                    : undefined,
              }
            : {}),
        },
      };
      if (existingIdx === -1) {
        existing.push(entry);
        added += 1;
      } else if (mode === 'overwrite_present') {
        existing[existingIdx] = entry;
        added += 1;
      }
    });
    next.people = existing;
    if (added > 0) summary.push(`${added} Residents`);
  }

  if (patch.jobs?.length) {
    const mergedJobs = [...(next.solJobs ?? [])];
    let addedJobs = 0;
    for (const j of patch.jobs) {
      const idx = mergedJobs.findIndex((x) => x.title.toLowerCase() === j.title.toLowerCase());
      if (idx === -1) {
        mergedJobs.push(j);
        addedJobs += 1;
      } else if (mode === 'overwrite_present') {
        mergedJobs[idx] = { ...j, id: mergedJobs[idx].id };
        addedJobs += 1;
      }
    }
    next.solJobs = mergedJobs;
    if (addedJobs > 0) summary.push(`${addedJobs} Jobs`);
  }

  if (patch.skippedUnderage?.length) {
    summary.push(`Skipped invalid/under-18 age: ${patch.skippedUnderage.join(', ')}`);
  }

  return { draft: next, summary };
}

export function buildSolProtagonistAssistPrompt(draft: CustomWorldDraft, hint: string): string {
  const explicitMode = draft.solConfig?.contentMode === 'explicit';
  const profileSchema =
    '"profile": { "gender": "Female|Male|Non-binary", "age": "24", "height": "172 cm", "weight": "66 kg", "hairStyle": "...", "hairColor": "...", "eyeColor": "...", "bwh": "88-58-86 cm (required if female; omit otherwise)", "build": "Athletic|Slender|Average|Stocky", "notableFeatures": "plain visual traits", "outfit": "plain clothing list" }';
  return [
    'Generate or polish a Slice-of-Life protagonist fact-sheet (STRICTLY ADULT, integer age >= 18).',
    ANTI_PROSE_RULE,
    'Fill all `profile` fields; include `bwh` when the character is female (required, not optional; omit otherwise).',
    `Town: ${draft.worldName || 'Cozy Town'} — ${draft.startingLocationDesc || draft.worldBible || 'Modern neighborhood'}`,
    draft.protagonist.name ? `Name: ${draft.protagonist.name}` : '',
    draft.protagonist.pronouns ? `Pronouns: ${draft.protagonist.pronouns}` : '',
    draft.protagonist.profile?.gender ? `Gender: ${draft.protagonist.profile.gender}` : '',
    hint.trim() ? `User direction: ${hint.trim()}` : '',
    explicitMode
      ? `Return ONLY raw JSON (plain fact-sheet only, NO explicit prose): { "name":"...","age":"24","pronouns":"she/her|he/him|they/them|she/they|he/they",${profileSchema},"appearance":"1 plain visual summary line","background":"2 plain factual sentences","voice":"Plain speech pattern","never":"Direct behavioral rule","explicitProfile":{"preferredTempo":"gentle|steady|rough|any","sexRole":"switch|dominant|submissive|service|bratty|shy|playful|intense","finishPref":"any|inside|pull_out|oral|chest","bedsideVoice":"...","anatomy":"...","turnOns":["..."],"kinkTags":["..."],"dislikes":["..."],"sensitiveSpots":["..."],"sexHabits":["..."]} }`
      : `Return ONLY raw JSON: { "name":"...","age":"24","pronouns":"she/her|he/him|they/them|she/they|he/they",${profileSchema},"appearance":"1 plain visual summary line","background":"2 plain factual sentences","voice":"Plain speech pattern","never":"Direct behavioral rule" }`,
  ]
    .filter(Boolean)
    .join('\n');
}

export function parseSolProtagonistAssistJson(
  raw: string,
  meta?: { finishReason?: string; explicitMode?: boolean },
): { ok: true; data: ProtagonistAssistPatch } | { ok: false; error: string } {
  const stripped = stripReasoningTags(raw);
  const candidate = stripped.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1]?.trim() ?? stripped;
  const firstBrace = candidate.indexOf('{');
  const rawObj =
    firstBrace >= 0 ? tryParseObject(candidate.slice(firstBrace)) : tryParseObject(candidate);
  const obj = rawObj ? unwrapNestedPayload(rawObj, true) : null;
  if (!obj) {
    return parseProtagonistAssistJson(raw, meta);
  }

  const topAge = asOptionalString(obj.age);
  const profile = parseAppearanceProfile(obj.profile, topAge);
  if (topAge !== undefined) {
    const check = validateAdultAge(topAge);
    if (!check.ok) {
      return { ok: false, error: `Protagonist age rejected: ${check.error}` };
    }
  }
  if (profile?.age !== undefined) {
    const pCheck = validateAdultAge(profile.age);
    if (!pCheck.ok) {
      return { ok: false, error: `Protagonist profile.age rejected: ${pCheck.error}` };
    }
  }

  const data: ProtagonistAssistPatch = {
    name: asOptionalString(obj.name),
    age: topAge,
    pronouns: asOptionalString(obj.pronouns),
    appearance: asOptionalString(obj.appearance, obj.visuals, obj.description),
    profile,
    background: asOptionalString(obj.background, obj.backstory, obj.bio),
    voice: asOptionalString(obj.voice, obj.speech),
    never: asOptionalString(obj.never, obj.antiPatterns),
  };

  if (meta?.explicitMode) {
    const nested =
      obj.explicitProfile && typeof obj.explicitProfile === 'object'
        ? (obj.explicitProfile as Record<string, unknown>)
        : obj;
    const ep = parseExplicitProfileFields(nested);
    if (ep) data.explicitProfile = ep;
  }

  if (!Object.values(data).some((v) => v !== undefined)) {
    return { ok: false, error: 'Protagonist JSON did not contain any recognized character fields.' };
  }
  return { ok: true, data };
}
