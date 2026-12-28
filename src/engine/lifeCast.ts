import { Entity, GameStateSnapshot, WorldPack } from '../types/game';
import { LifeBirthday, LifeProfile, Season, StaticScheduleSlot } from '../types/lifeSim';
import { SEASONS } from './lifeClock';
import { formatPronounLabel, parsePronounInput, validateAdultAge } from './lifeProfile';
import { BOND_THRESHOLDS, createInitialRelationship } from './relationships';
import { findWorldNode, getAllWorldNodes } from './worldNodes';

function hashStr(input: string, seed = 1): number {
  let h = (Math.floor(seed) ^ 0x811c9dc5) >>> 0;
  for (let i = 0; i < input.length; i += 1) {
    h = Math.imul(h ^ input.charCodeAt(i), 0x01000193) >>> 0;
  }
  return h;
}

function buildDeterministicSchedule(homeNodeId: string, allNodeIds: string[], seed: number): StaticScheduleSlot {
  const others = allNodeIds.filter((id) => id !== homeNodeId);
  const alt1 = others[seed % Math.max(1, others.length)] ?? homeNodeId;
  const alt2 = others[(seed + 1) % Math.max(1, others.length)] ?? homeNodeId;
  return {
    weekday: {
      morning: homeNodeId,
      afternoon: homeNodeId,
      evening: alt1,
      night: homeNodeId,
    },
    weekend: {
      morning: alt1,
      afternoon: alt2,
      evening: alt2,
      night: homeNodeId,
    },
  };
}

function pickBirthday(id: string, seasonLength: 14 | 28, seed: number): LifeBirthday {
  const h = hashStr(id, seed);
  const season: Season = SEASONS[h % SEASONS.length];
  const day = ((h >>> 4) % seasonLength) + 1;
  return { season, day };
}

function pickTagsFromWorld(pack: WorldPack, id: string, seed: number): {
  lovedTags: string[];
  likedTags: string[];
  dislikedTags: string[];
} {
  const tagSet = new Set<string>();
  for (const item of pack.items) {
    for (const t of item.lifeTags ?? []) {
      const norm = t.trim().toLowerCase();
      if (norm && norm !== 'outfit') tagSet.add(norm);
    }
  }
  const pool = Array.from(tagSet);
  if (pool.length === 0) {
    return { lovedTags: ['coffee'], likedTags: ['snack', 'cozy'], dislikedTags: ['fitness'] };
  }
  const h = hashStr(id, seed + 17);
  const loved = pool[h % pool.length];
  const liked1 = pool[(h + 1) % pool.length];
  const liked2 = pool[(h + 2) % pool.length];
  const disliked = pool[(h + 3) % pool.length];
  return {
    lovedTags: [loved],
    likedTags: Array.from(new Set([liked1, liked2].filter((t) => t !== loved))),
    dislikedTags: disliked !== loved && disliked !== liked1 && disliked !== liked2 ? [disliked] : [],
  };
}

export interface PromoteAmbientOptions {
  age: number | string;
  pronouns?: string;
  homeNodeId?: string;
  occupation?: string;
  voice?: string;
  never?: string;
  samples?: string[];
}

/**
 * Atomically promotes a `spawn_npc` ambient extra into `state.entities` keeping the exact same `id`,
 * preserving `portraitOverrides[id]` and `memoryNotes`, capping converted bond below Tier 3,
 * enforcing `age >= 18`, and removing them from `ambientNpcs` + `ambientNpcState`.
 */
export function promoteAmbientNpcToBonds(
  state: GameStateSnapshot,
  ambientId: string,
  pack: WorldPack,
  options: PromoteAmbientOptions,
): { ok: true; state: GameStateSnapshot; entity: Entity; message: string } | { ok: false; message: string } {
  const life = state.lifeSim;
  if (!life) return { ok: false, message: 'No Slice of Life state.' };
  const ageCheck = validateAdultAge(options.age);
  if (!ageCheck.ok) return { ok: false, message: ageCheck.error };

  if (state.entities[ambientId]) {
    return { ok: false, message: 'That contact is already in Bonds.' };
  }

  const allNodes = getAllWorldNodes(pack, state);
  const hostNode = allNodes.find((n) => n.ambientNpcs.some((a) => a.id === ambientId));
  const ambient = hostNode?.ambientNpcs.find((a) => a.id === ambientId);
  if (!hostNode || !ambient) {
    return { ok: false, message: `Could not locate ambient resident "${ambientId}".` };
  }

  const allNodeIds = allNodes.map((n) => n.id);
  const homeNodeId =
    options.homeNodeId && allNodeIds.includes(options.homeNodeId)
      ? options.homeNodeId
      : hostNode.id;
  const seed = hashStr(ambientId, state.rngSeed);
  const inferredPronoun = (() => {
    const g = (ambient.profile?.gender ?? '').trim().toLowerCase();
    if (/\b(woman|female|trans woman|femme|lady)\b/.test(g)) return 'she/her';
    if (/\b(man|male|trans man|masc|gentleman)\b/.test(g)) return 'he/him';
    return 'they/them';
  })();
  const pronouns = parsePronounInput(options.pronouns ?? inferredPronoun);
  const tags = pickTagsFromWorld(pack, ambientId, state.rngSeed);

  const lifeProfile: LifeProfile = {
    age: ageCheck.age,
    pronouns,
    genderIdentity: ambient.profile?.gender,
    occupation: options.occupation ?? 'Harborlight resident',
    bio: ambient.blurb,
    homeNodeId,
    birthday: pickBirthday(ambientId, life.config.seasonLength, state.rngSeed),
    lovedTags: tags.lovedTags,
    likedTags: tags.likedTags,
    dislikedTags: tags.dislikedTags,
    staticSchedule: buildDeterministicSchedule(homeNodeId, allNodeIds, seed),
  };

  const tracked = state.ambientNpcState?.[ambientId];
  // Softly convert ambient affinity to starting bond, strictly capped below Tier 3!
  const rawBond = Math.max(0, Math.round((tracked?.affinity ?? 0) * 6));
  const startingBond = Math.min(BOND_THRESHOLDS[3] - 1, rawBond);
  const startTier: 0 | 1 | 2 = startingBond >= BOND_THRESHOLDS[2] ? 2 : startingBond >= BOND_THRESHOLDS[1] ? 1 : 0;

  const rel = createInitialRelationship({ met: true });
  rel.bond = startingBond;
  rel.tier = startTier;
  rel.status = startTier === 2 ? 'friend' : 'acquaintance';
  rel.lastMetDay = life.day;
  rel.milestones = [{ id: `ms_${ambientId}_promo`, tier: startTier, day: life.day, label: 'Added to Bonds' }];

  const portrait = state.portraitOverrides[ambientId];
  const colors = ['#5D89B3', '#7A9A6B', '#C97B63', '#8B79A8', '#B8894D'];
  const entity: Entity = {
    id: ambientId, // Exact same ID preserves portraits, speaker tags & memories!
    name: ambient.name,
    tier: 2,
    role: 'NPC',
    blurb: ambient.blurb,
    monogram: ambient.name.slice(0, 1).toUpperCase(),
    accentColor: colors[seed % colors.length],
    portraitId: portrait?.portraitId,
    portraitFit: portrait?.fit,
    level: 1,
    xp: 0,
    baseAttributes: {},
    pools: { hp: 100, mp: 100 },
    derived: {},
    equipment: {},
    skillIds: [],
    cooldowns: {},
    statuses: [],
    gambits: [],
    defaultBand: 'Close',
    downed: false,
    dead: false,
    deathSaves: { successes: 0, failures: 0 },
    age: String(ageCheck.age),
    pronouns: formatPronounLabel(pronouns),
    profile: ambient.profile,
    locationNodeId: homeNodeId,
    voice: options.voice?.trim() || `${ambient.name} speaks warmly and plainly in everyday conversation.`,
    never: options.never?.trim() || 'Never breaks character or forces romance.',
    samples: options.samples?.length ? options.samples : [ambient.dialogueLine ?? `Good seeing you around ${hostNode.name}.`],
    memoryNotes: tracked?.memoryNotes ? [...tracked.memoryNotes] : [],
    mood: tracked?.mood ?? 'Steady',
    lifeProfile,
    relationship: rel,
  };

  // Remove atomically from host node ambientNpcs and clear ambientNpcState[ambientId]
  const updatedHost = {
    ...hostNode,
    ambientNpcs: hostNode.ambientNpcs.filter((a) => a.id !== ambientId),
  };
  const nextDynamic = [...(state.dynamicNodes ?? [])];
  const dynIdx = nextDynamic.findIndex((n) => n.id === hostNode.id);
  if (dynIdx === -1) nextDynamic.push(updatedHost);
  else nextDynamic[dynIdx] = updatedHost;

  const nextAmbState = { ...(state.ambientNpcState ?? {}) };
  delete nextAmbState[ambientId];

  return {
    ok: true,
    entity,
    state: {
      ...state,
      entities: { ...state.entities, [ambientId]: entity },
      dynamicNodes: nextDynamic,
      ambientNpcState: nextAmbState,
    },
    message: `${entity.name} added to Bonds (Tier ${startTier}, ${startingBond} Bond). Portraits & memories preserved!`,
  };
}

export function createCustomBondContact(
  state: GameStateSnapshot,
  pack: WorldPack,
  input: {
    name: string;
    trope: string;
    age: number | string;
    pronouns?: string;
    homeNodeId?: string;
  },
): { ok: true; state: GameStateSnapshot; entity: Entity; message: string } | { ok: false; message: string } {
  const life = state.lifeSim;
  if (!life) return { ok: false, message: 'No Slice of Life state.' };
  const ageCheck = validateAdultAge(input.age);
  if (!ageCheck.ok) return { ok: false, message: ageCheck.error };
  const name = input.name.trim();
  if (!name) return { ok: false, message: 'Enter a name for the new contact.' };

  const id = `sol_custom_${state.nextIdCounter}`;
  const allNodes = getAllWorldNodes(pack, state);
  const homeNodeId = input.homeNodeId ?? findWorldNode(pack, state, state.currentNodeId)?.id ?? allNodes[0]?.id ?? state.currentNodeId;
  const seed = hashStr(id, state.rngSeed);
  const pronouns = parsePronounInput(input.pronouns ?? 'they/them');
  const tags = pickTagsFromWorld(pack, id, state.rngSeed);
  const colors = ['#5D89B3', '#7A9A6B', '#C97B63', '#8B79A8', '#B8894D'];

  const entity: Entity = {
    id,
    name,
    tier: 2,
    role: 'NPC',
    blurb: input.trope.trim() || 'New town contact.',
    monogram: name.slice(0, 1).toUpperCase(),
    accentColor: colors[seed % colors.length],
    level: 1,
    xp: 0,
    baseAttributes: {},
    pools: { hp: 100, mp: 100 },
    derived: {},
    equipment: {},
    skillIds: [],
    cooldowns: {},
    statuses: [],
    gambits: [],
    defaultBand: 'Close',
    downed: false,
    dead: false,
    deathSaves: { successes: 0, failures: 0 },
    age: String(ageCheck.age),
    pronouns: formatPronounLabel(pronouns),
    locationNodeId: homeNodeId,
    voice: `${name} speaks naturally based on: ${input.trope.trim() || 'everyday local life'}.`,
    never: 'Never ignores stated relationship boundaries.',
    samples: [`Hey, I’m ${name}. Nice running into you!`],
    memoryNotes: [],
    lifeProfile: {
      age: ageCheck.age,
      pronouns,
      bio: input.trope.trim(),
      homeNodeId,
      occupation: input.trope.trim().slice(0, 40) || 'Local',
      birthday: pickBirthday(id, life.config.seasonLength, state.rngSeed),
      lovedTags: tags.lovedTags,
      likedTags: tags.likedTags,
      dislikedTags: tags.dislikedTags,
      staticSchedule: buildDeterministicSchedule(homeNodeId, allNodes.map((n) => n.id), seed),
    },
    relationship: createInitialRelationship({ met: true }),
  };

  return {
    ok: true,
    entity,
    state: {
      ...state,
      nextIdCounter: state.nextIdCounter + 1,
      entities: { ...state.entities, [id]: entity },
    },
    message: `Added ${name} to Bonds!`,
  };
}
