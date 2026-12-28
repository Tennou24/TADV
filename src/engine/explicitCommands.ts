import { Entity, GameStateSnapshot } from '../types/game';
import {
  ActiveExplicitSceneState,
  BeatLength,
  ClothingState,
  ExplicitPacing,
  ExplicitPositionPreset,
  ExplicitTempo,
  FinishPref,
  HeatLevel,
  PreferredTempo,
  RelationshipState,
  SexRoleTag,
} from '../types/lifeSim';
import { computeCondition } from './lifeClock';
import { canBeIntimate, canGroupBeIntimate } from './intimacyGate';
import { createInitialRelationship } from './relationships';
import { clampBar, getRepeatMultiplier } from './scenePulse';

function escapeXmlAttrOrText(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

export const EXPLICIT_POSITION_PRESETS: { id: ExplicitPositionPreset; label: string }[] = [
  { id: 'standing', label: 'Standing' },
  { id: 'sitting', label: 'Sitting' },
  { id: 'missionary', label: 'Missionary' },
  { id: 'on_top', label: 'On Top' },
  { id: 'from_behind', label: 'From Behind' },
  { id: 'oral', label: 'Oral' },
  { id: 'side', label: 'Side' },
  { id: 'custom', label: 'Custom' },
];

export const PREFERRED_TEMPO_OPTIONS: { id: PreferredTempo; label: string }[] = [
  { id: 'any', label: 'Any Tempo' },
  { id: 'gentle', label: 'Gentle' },
  { id: 'steady', label: 'Steady' },
  { id: 'rough', label: 'Rough' },
];

export const SEX_ROLE_OPTIONS: { id: SexRoleTag; label: string }[] = [
  { id: 'switch', label: 'Switch' },
  { id: 'dominant', label: 'Dominant' },
  { id: 'submissive', label: 'Submissive' },
  { id: 'service', label: 'Service' },
  { id: 'bratty', label: 'Bratty' },
  { id: 'shy', label: 'Shy' },
  { id: 'playful', label: 'Playful' },
  { id: 'intense', label: 'Intense' },
];

export const FINISH_PREF_OPTIONS: { id: FinishPref; label: string }[] = [
  { id: 'any', label: 'Any' },
  { id: 'inside', label: 'Inside' },
  { id: 'pull_out', label: 'Pull Out' },
  { id: 'oral', label: 'Oral' },
  { id: 'chest', label: 'Chest / Body' },
];

export const TURN_ON_PRESETS = [
  'eye_contact',
  'dirty_talk',
  'praise',
  'slow_build',
  'rough_hands',
  'neck_attention',
  'whispering',
  'taking_charge',
  'being_led',
];

export const KINK_TAG_PRESETS = [
  'edging',
  'praise_kink',
  'light_restraint',
  'biting',
  'spanking',
  'mirror_play',
  'blindfold',
  'roleplay',
  'overstimulation',
  'marks_skin',
];

export const DISLIKE_PRESETS = [
  'rough_pace',
  'choking',
  'humiliation',
  'biting',
  'spanking',
  'dirty_talk',
  'public_risk',
  'rushing',
];

export const SENSITIVE_SPOT_PRESETS = [
  'neck',
  'ears',
  'inner_thigh',
  'lower_back',
  'collarbone',
  'hips',
  'nipples',
  'nape',
];

export const SEX_HABIT_PRESETS = [
  'eye_contact',
  'quiet',
  'vocal',
  'clingy',
  'handsy',
  'biting',
  'blushes_hard',
  'dirty_talk',
  'checks_in',
  'praise_heavy',
  'marks_skin',
  'aftercare_cuddler',
  'sleeps_right_after',
];

export type ExplicitCommandPool =
  | 'kiss_touch'
  | 'undress'
  | 'foreplay'
  | 'position'
  | 'main_act'
  | 'tease_edge'
  | 'dirty_talk'
  | 'pacing'
  | 'finish'
  | 'round2'
  | 'aftercare'
  | 'role_chip';

export interface ExplicitCommandDef {
  id: string;
  pool: ExplicitCommandPool;
  label: string;
  promptHint: string;
  targetHeat: HeatLevel;
  playerArousalDelta: number;
  partnerArousalDelta: number;
  syncDelta: number;
  staminaCost: number;
  tags: string[];
  clothingStep?: boolean;
  isEdge?: boolean;
  isFinish?: boolean;
  isRound2?: boolean;
  isAftercare?: boolean;
  isWrap?: boolean;
  minPhase?: 0 | 1 | 2 | 3 | 4;
  minArousal?: number;
  onlyAfterOrgasm?: boolean;
  roleTrigger?: SexRoleTag;
  /** True when the player has already discovered this matches a liked preference/kink/spot. */
  liked?: boolean;
  /** True when the player has already discovered this matches a disliked tag. */
  disliked?: boolean;
  /** Non-1.0 repeat multiplier preview. */
  repeatMult?: 1 | 0.6 | 0.3;
}

const BASE_COMMANDS: ExplicitCommandDef[] = [
  {
    id: 'kiss_touch',
    pool: 'kiss_touch',
    label: 'Kiss / Touch',
    promptHint: 'Slow kisses and hands on skin, keeping the pace attentive.',
    targetHeat: 1,
    playerArousalDelta: 10,
    partnerArousalDelta: 12,
    syncDelta: 8,
    staminaCost: 2,
    tags: ['slow_build', 'neck', 'collarbone'],
  },
  {
    id: 'neck_focus',
    pool: 'kiss_touch',
    label: 'Neck / Ears',
    promptHint: 'Focus mouth and hands along neck, ears, and collarbone.',
    targetHeat: 1,
    playerArousalDelta: 10,
    partnerArousalDelta: 15,
    syncDelta: 6,
    staminaCost: 3,
    tags: ['neck', 'neck_attention', 'ears', 'nape', 'collarbone'],
  },
  {
    id: 'undress',
    pool: 'undress',
    label: 'Undress',
    promptHint: 'Loosen or remove clothing to move to the next clothing state.',
    targetHeat: 1,
    playerArousalDelta: 10,
    partnerArousalDelta: 10,
    syncDelta: 4,
    staminaCost: 3,
    tags: ['undress', 'slow_build'],
    clothingStep: true,
  },
  {
    id: 'foreplay_hands',
    pool: 'foreplay',
    label: 'Foreplay (Hands)',
    promptHint: 'Explicit manual stimulation and teasing across sensitive areas.',
    targetHeat: 2,
    playerArousalDelta: 15,
    partnerArousalDelta: 20,
    syncDelta: 6,
    staminaCost: 6,
    tags: ['hands', 'inner_thigh', 'nipples', 'hips', 'lower_back'],
  },
  {
    id: 'foreplay_oral',
    pool: 'foreplay',
    label: 'Oral',
    promptHint: 'Explicit oral sex matching the current target and tempo.',
    targetHeat: 2,
    playerArousalDelta: 16,
    partnerArousalDelta: 24,
    syncDelta: 6,
    staminaCost: 8,
    tags: ['oral', 'inner_thigh'],
  },
  {
    id: 'main_act',
    pool: 'main_act',
    label: 'Main Act',
    promptHint: 'Explicit main sex act (penetration, grinding, hands, oral, or toys) in the active position.',
    targetHeat: 3,
    playerArousalDelta: 24,
    partnerArousalDelta: 24,
    syncDelta: 6,
    staminaCost: 11,
    tags: ['main_act', 'hips', 'rough_hands'],
  },
  {
    id: 'dirty_talk',
    pool: 'dirty_talk',
    label: 'Dirty Talk',
    promptHint: 'Plain explicit dirty talk or praise matching the partner voice.',
    targetHeat: 2,
    playerArousalDelta: 8,
    partnerArousalDelta: 12,
    syncDelta: 7,
    staminaCost: 1,
    tags: ['dirty_talk', 'praise', 'praise_kink', 'whispering', 'eye_contact'],
  },
  {
    id: 'tease_edge',
    pool: 'tease_edge',
    label: 'Edge / Hold Back',
    promptHint: 'Pull back right near peak to tease and extend the build without finishing yet.',
    targetHeat: 2,
    playerArousalDelta: -10,
    partnerArousalDelta: -12,
    syncDelta: 5,
    staminaCost: 4,
    tags: ['edging', 'slow_build', 'overstimulation'],
    isEdge: true,
    minArousal: 65,
  },
  {
    id: 'slow_down',
    pool: 'pacing',
    label: 'Slow Down / Catch Breath',
    promptHint: 'Ease tempo to catch breath while staying physically close.',
    targetHeat: 1,
    playerArousalDelta: -6,
    partnerArousalDelta: -4,
    syncDelta: 9,
    staminaCost: -8,
    tags: ['slow_build', 'eye_contact'],
  },
  {
    id: 'speed_up',
    pool: 'pacing',
    label: 'Speed Up',
    promptHint: 'Drive the pace harder toward peak arousal.',
    targetHeat: 3,
    playerArousalDelta: 18,
    partnerArousalDelta: 18,
    syncDelta: 2,
    staminaCost: 9,
    tags: ['rough_hands', 'rough_pace'],
  },
  {
    id: 'finish_cum',
    pool: 'finish',
    label: 'Push Over / Finish',
    promptHint: 'Push past peak to orgasm explicitly; do not fade to black afterward.',
    targetHeat: 3,
    playerArousalDelta: 22,
    partnerArousalDelta: 22,
    syncDelta: 10,
    staminaCost: 9,
    tags: ['finish', 'overstimulation'],
    isFinish: true,
    minArousal: 85,
  },
  {
    id: 'round_2',
    pool: 'round2',
    label: 'Round 2',
    promptHint: 'Reset arousal after orgasm and keep going for another round with heavier stamina drain.',
    targetHeat: 2,
    playerArousalDelta: 0,
    partnerArousalDelta: 0,
    syncDelta: 4,
    staminaCost: 12,
    tags: ['round2', 'overstimulation'],
    isRound2: true,
    onlyAfterOrgasm: true,
  },
  {
    id: 'aftercare_cuddle',
    pool: 'aftercare',
    label: 'Aftercare / Talk',
    promptHint: 'Cool down, clean up, hold each other, and pillow talk (can reveal a preference).',
    targetHeat: 0,
    playerArousalDelta: -20,
    partnerArousalDelta: -20,
    syncDelta: 16,
    staminaCost: -4,
    tags: ['aftercare', 'eye_contact', 'praise'],
    isAftercare: true,
    onlyAfterOrgasm: true,
  },
  {
    id: 'wrap_scene',
    pool: 'aftercare',
    label: 'Wrap Up Scene',
    promptHint: 'End the scene on the player’s terms and return to normal Slice-of-Life play.',
    targetHeat: 0,
    playerArousalDelta: 0,
    partnerArousalDelta: 0,
    syncDelta: 6,
    staminaCost: 0,
    tags: ['aftercare'],
    isWrap: true,
  },
];

const SEX_ROLE_CHIPS: Partial<Record<SexRoleTag, ExplicitCommandDef>> = {
  dominant: {
    id: 'role_let_lead',
    pool: 'role_chip',
    label: 'Let Them Lead',
    promptHint: 'Hand control to the dominant partner so they steer pace and position.',
    targetHeat: 2,
    playerArousalDelta: 16,
    partnerArousalDelta: 18,
    syncDelta: 12,
    staminaCost: 5,
    tags: ['being_led', 'taking_charge'],
    roleTrigger: 'dominant',
  },
  submissive: {
    id: 'role_take_charge',
    pool: 'role_chip',
    label: 'Take Charge',
    promptHint: 'Pin down direction and lead the submissive partner firmly.',
    targetHeat: 2,
    playerArousalDelta: 18,
    partnerArousalDelta: 20,
    syncDelta: 12,
    staminaCost: 6,
    tags: ['taking_charge', 'being_led', 'light_restraint'],
    roleTrigger: 'submissive',
  },
  bratty: {
    id: 'role_hold_tease',
    pool: 'role_chip',
    label: 'Hold Down / Tease Back',
    promptHint: 'Match the bratty energy directly by pinning or teasing right back.',
    targetHeat: 2,
    playerArousalDelta: 15,
    partnerArousalDelta: 19,
    syncDelta: 11,
    staminaCost: 6,
    tags: ['light_restraint', 'biting', 'edging'],
    roleTrigger: 'bratty',
  },
};

function nextClothingState(cur: ClothingState): ClothingState {
  if (cur === 'dressed') return 'undone';
  return 'undressed';
}

function deriveExplicitPhase(scene: Pick<ActiveExplicitSceneState, 'playerArousal' | 'partnerArousal' | 'orgasmCount' | 'scene_state'>): 0 | 1 | 2 | 3 | 4 {
  if (scene.scene_state === 'aftercare' || scene.scene_state === 'wrapped') return 4;
  const partnerMax = Math.max(0, ...Object.values(scene.partnerArousal));
  const peak = Math.max(scene.playerArousal, partnerMax);
  if (peak >= 85) return 3;
  if (peak >= 48) return 2;
  if (peak >= 22) return 1;
  return 0;
}

function getDiscoveredLikesForTargets(targets: Entity[]): Set<string> {
  const likes = new Set<string>();
  for (const t of targets) {
    const rel = t.relationship;
    for (const tag of rel?.discoveredTurnOns ?? []) likes.add(tag.toLowerCase());
    for (const tag of rel?.discoveredKinks ?? []) likes.add(tag.toLowerCase());
    for (const tag of rel?.discoveredSensitiveSpots ?? []) likes.add(tag.toLowerCase());
  }
  return likes;
}

function getDiscoveredDislikesForTargets(targets: Entity[]): Set<string> {
  const dislikes = new Set<string>();
  for (const t of targets) {
    for (const tag of t.relationship?.discoveredDislikes ?? []) dislikes.add(tag.toLowerCase());
  }
  return dislikes;
}

export function getTargetEntities(scene: ActiveExplicitSceneState, state: GameStateSnapshot): Entity[] {
  if (scene.targetId === 'all') {
    return scene.partnerIds.map((id) => state.entities[id]).filter((e): e is Entity => Boolean(e));
  }
  if (!scene.partnerIds.includes(scene.targetId)) return [];
  const ent = state.entities[scene.targetId];
  return ent ? [ent] : [];
}

export function createActiveExplicitScene(
  state: GameStateSnapshot,
  partnerIds: string[],
  options?: {
    tempo?: ExplicitTempo;
    position?: ExplicitPositionPreset;
    customPosition?: string;
    pacing?: ExplicitPacing;
    beatLength?: BeatLength;
  },
): { ok: true; scene: ActiveExplicitSceneState } | { ok: false; reason: string } {
  const gate = canGroupBeIntimate(partnerIds, state);
  if (!gate.allowed) {
    return { ok: false, reason: `Explicit scene locked (${gate.blockedReasons.join(' | ')}).` };
  }
  const life = state.lifeSim!;
  const player = state.partyIds.map((id) => state.entities[id]).find((e) => e?.isPlayer);
  const uniqueIds = Array.from(new Set(partnerIds));
  const clothing: Record<string, ClothingState> = {};
  const partnerArousal: Record<string, number> = {};
  const partnerOrgasms: Record<string, number> = {};
  if (player) clothing[player.id] = 'dressed';
  for (const id of uniqueIds) {
    clothing[id] = 'dressed';
    partnerArousal[id] = 15;
    partnerOrgasms[id] = 0;
  }

  return {
    ok: true,
    scene: {
      partnerIds: uniqueIds,
      venue: state.currentNodeId,
      phase: 0,
      beatCount: 0,
      round: 1,
      pacing: options?.pacing ?? life.explicitPacing ?? 'natural',
      beatLength: options?.beatLength ?? life.explicitBeatLength ?? 'standard',
      tempo: options?.tempo ?? 'steady',
      position: options?.position ?? 'sitting',
      customPosition: options?.customPosition,
      clothing,
      playerArousal: 15,
      partnerArousal,
      orgasmCount: { player: 0, partners: partnerOrgasms },
      sync: 55,
      heat: 1,
      stamina: clampBar(life.energy),
      lastActs: [],
      scene_state: 'active',
      lastTags: [],
      targetId: 'all',
    },
  };
}

/**
 * Builds the reactive 2–3 row command deck for the current phase, target, stamina,
 * discovered preferences/dislikes, and partner `sexRole` chips.
 */
export function buildReactiveExplicitCommands(
  scene: ActiveExplicitSceneState,
  state: GameStateSnapshot,
): ExplicitCommandDef[] {
  const targets = getTargetEntities(scene, state);
  const allTargetsUndressed = targets.length > 0 && targets.every((t) => scene.clothing[t.id] === 'undressed');
  const partnerMax = Math.max(0, ...targets.map((t) => scene.partnerArousal[t.id] ?? 0));
  const maxArousal = Math.max(scene.playerArousal, partnerMax);
  const totalOrgasms =
    scene.orgasmCount.player +
    Object.values(scene.orgasmCount.partners).reduce((a, b) => a + b, 0);
  const likes = getDiscoveredLikesForTargets(targets);
  const dislikes = getDiscoveredDislikesForTargets(targets);

  const out: ExplicitCommandDef[] = [];

  for (const cmd of BASE_COMMANDS) {
    if (cmd.id === 'undress' && allTargetsUndressed) continue;
    if (cmd.isEdge && maxArousal < (cmd.minArousal ?? 65)) continue;
    if (cmd.isFinish && maxArousal < (cmd.minArousal ?? 85)) continue;
    if (cmd.isRound2 && totalOrgasms < 1) continue;
    if (cmd.isAftercare && totalOrgasms < 1 && scene.phase < 3) continue;
    if (cmd.id === 'slow_down' && scene.stamina > 35 && scene.heat < 2 && scene.phase < 2) continue;
    if (cmd.id === 'speed_up' && (scene.stamina <= 15 || scene.phase < 1)) continue;
    if (cmd.id === 'main_act' && scene.scene_state === 'aftercare') continue;
    if (cmd.id === 'wrap_scene' && scene.beatCount === 0 && totalOrgasms === 0) continue;

    const rawLiked = cmd.tags.some((t) => likes.has(t.toLowerCase()));
    const disliked = cmd.tags.some((t) => dislikes.has(t.toLowerCase()));
    const liked = rawLiked && !disliked;
    const repeatMult = cmd.isWrap || cmd.isRound2 || cmd.isAftercare || cmd.isFinish
      ? 1
      : getRepeatMultiplier(scene.lastActs, cmd.id);

    out.push({ ...cmd, liked, disliked, repeatMult });
  }

  // Surface reactive sexRole command chips based on targeted partner(s).
  const addedRoleIds = new Set<string>();
  for (const t of targets) {
    const role = t.lifeProfile?.sexRole;
    if (!role) continue;
    const chip = SEX_ROLE_CHIPS[role];
    if (chip && !addedRoleIds.has(chip.id)) {
      addedRoleIds.add(chip.id);
      const liked = chip.tags.some((tag) => likes.has(tag.toLowerCase()));
      const disliked = chip.tags.some((tag) => dislikes.has(tag.toLowerCase()));
      out.push({
        ...chip,
        liked,
        disliked,
        repeatMult: getRepeatMultiplier(scene.lastActs, chip.id),
      });
    }
  }

  return out;
}

function discoverMatchingTagsForNpc(
  npc: Entity,
  commandTags: string[],
  revealOneOnAftercare: boolean,
): { relationship: RelationshipState; notes: string[] } {
  const lp = npc.lifeProfile;
  const rel: RelationshipState = {
    ...(npc.relationship ?? createInitialRelationship({ met: true })),
    hasExplicitScene: true,
    discoveredTurnOns: [...(npc.relationship?.discoveredTurnOns ?? [])],
    discoveredKinks: [...(npc.relationship?.discoveredKinks ?? [])],
    discoveredDislikes: [...(npc.relationship?.discoveredDislikes ?? [])],
    discoveredSensitiveSpots: [...(npc.relationship?.discoveredSensitiveSpots ?? [])],
  };
  const notes: string[] = [];
  if (!lp) return { relationship: rel, notes };

  const cmdSet = new Set(commandTags.map((t) => t.toLowerCase()));
  const checkList = (
    source: string[] | undefined,
    bucket: string[],
    label: string,
  ) => {
    for (const raw of source ?? []) {
      const tag = raw.toLowerCase();
      if (bucket.includes(tag)) continue;
      if (cmdSet.has(tag)) {
        bucket.push(tag);
        notes.push(`Discovered ${npc.name}'s ${label}: #${tag}`);
      }
    }
  };

  checkList(lp.turnOns, rel.discoveredTurnOns!, 'turn-on');
  checkList(lp.kinkTags, rel.discoveredKinks!, 'kink');
  checkList(lp.dislikes, rel.discoveredDislikes!, 'dislike');
  checkList(lp.sensitiveSpots, rel.discoveredSensitiveSpots!, 'sensitive spot');

  if (revealOneOnAftercare) {
    const pools: [string[] | undefined, string[], string][] = [
      [lp.turnOns, rel.discoveredTurnOns!, 'turn-on'],
      [lp.kinkTags, rel.discoveredKinks!, 'kink'],
      [lp.sensitiveSpots, rel.discoveredSensitiveSpots!, 'sensitive spot'],
      [lp.dislikes, rel.discoveredDislikes!, 'dislike'],
    ];
    let revealed = false;
    for (const [src, dst, label] of pools) {
      if (revealed) break;
      for (const raw of src ?? []) {
        const tag = raw.toLowerCase();
        if (!dst.includes(tag)) {
          dst.push(tag);
          notes.push(`Pillow talk revealed ${npc.name}'s ${label}: #${tag}`);
          revealed = true;
          break;
        }
      }
    }
  }

  return { relationship: rel, notes };
}

export interface ExplicitCommandResult {
  ok: boolean;
  state: GameStateSnapshot;
  summary: string;
  discoveryNotes: string[];
  wrapped: boolean;
}

export function applyExplicitCommand(
  state: GameStateSnapshot,
  input: {
    commandId: string;
    tempo?: ExplicitTempo;
    note?: string;
    targetId?: 'all' | string;
    position?: ExplicitPositionPreset;
    customPosition?: string;
  },
): ExplicitCommandResult {
  const life = state.lifeSim;
  const scene = life?.activeScene;
  if (!life || !scene) {
    return { ok: false, state, summary: 'No active explicit scene.', discoveryNotes: [], wrapped: false };
  }

  const nextTempo = input.tempo ?? scene.tempo;
  const nextTarget = input.targetId ?? scene.targetId;
  const nextPos = input.position ?? scene.position;
  const nextCustomPos = input.customPosition !== undefined ? input.customPosition : scene.customPosition;

  const workingScene: ActiveExplicitSceneState = {
    ...scene,
    tempo: nextTempo,
    targetId: nextTarget,
    position: nextPos,
    customPosition: nextCustomPos,
  };

  if (input.commandId === 'wrap_scene') {
    const endRes = endExplicitScene({
      ...state,
      lifeSim: { ...life, activeScene: workingScene },
    });
    return {
      ok: true,
      state: endRes.state,
      summary: endRes.summary,
      discoveryNotes: [],
      wrapped: true,
    };
  }

  const cmds = buildReactiveExplicitCommands(workingScene, state);
  const cmd = cmds.find((c) => c.id === input.commandId);
  if (!cmd) {
    return {
      ok: false,
      state,
      summary: 'Command not available in current scene state.',
      discoveryNotes: [],
      wrapped: false,
    };
  }

  const player = state.partyIds.map((id) => state.entities[id]).find((e) => e?.isPlayer);
  const targets = getTargetEntities(workingScene, state);
  if (targets.length === 0) {
    return { ok: false, state, summary: 'No valid target in active scene.', discoveryNotes: [], wrapped: false };
  }
  const nextEntities = { ...state.entities };
  const discoveryNotes: string[] = [];

  if (cmd.isRound2) {
    const round = workingScene.round + 1;
    const drain = Math.round(cmd.staminaCost * (1 + (round - 1) * 0.25));
    const stamina = clampBar(workingScene.stamina - drain);
    const partnerArousal: Record<string, number> = {};
    for (const id of workingScene.partnerIds) partnerArousal[id] = 22;
    const fatigued = stamina <= 0;
    const updatedScene: ActiveExplicitSceneState = {
      ...workingScene,
      round,
      beatCount: workingScene.beatCount + 1,
      playerArousal: 22,
      partnerArousal,
      heat: fatigued ? 0 : 2,
      stamina,
      scene_state: fatigued ? 'aftercare' : 'active',
      phase: fatigued ? 4 : 1,
      lastActs: [...workingScene.lastActs, cmd.id].slice(-6),
      lastTags: cmd.tags,
    };
    const nextLife = {
      ...life,
      energy: stamina,
      lateNightFatigue: fatigued ? true : life.lateNightFatigue,
      condition: computeCondition(life.mood, stamina, fatigued ? true : life.lateNightFatigue),
      activeScene: updatedScene,
    };
    const summary = fatigued
      ? `Round ${round} hit 0 Stamina — heavy fatigue set in.`
      : `Round ${round} started (Stamina ${stamina}, arousal reset).`;
    return {
      ok: true,
      state: { ...state, lifeSim: nextLife },
      summary,
      discoveryNotes,
      wrapped: false,
    };
  }

  const repeatMult = cmd.isAftercare || cmd.isFinish ? 1 : getRepeatMultiplier(workingScene.lastActs, cmd.id);
  const tempoStaminaMod = nextTempo === 'rough' ? 3 : nextTempo === 'gentle' ? -1 : 0;
  const roundDrainMult = 1 + Math.max(0, workingScene.round - 1) * 0.25;
  const rawCost = cmd.staminaCost > 0 ? Math.round((cmd.staminaCost + tempoStaminaMod) * roundDrainMult) : cmd.staminaCost;
  const stamina = clampBar(workingScene.stamina - rawCost);

  // Clothing transition
  const clothing: Record<string, ClothingState> = { ...workingScene.clothing };
  if (cmd.clothingStep) {
    if (player) clothing[player.id] = nextClothingState(clothing[player.id] ?? 'dressed');
    for (const t of targets) clothing[t.id] = nextClothingState(clothing[t.id] ?? 'dressed');
  }

  // Per-partner arousal, preferredTempo match/clash, sensitiveSpots bonus, and discovery
  const isCooldownBeat = Boolean(cmd.isAftercare || cmd.id === 'slow_down');
  const partnerArousal = { ...workingScene.partnerArousal };
  const partnerOrgasms = { ...workingScene.orgasmCount.partners };
  let syncTempoDeltaSum = 0;
  const rawPlayerBase =
    cmd.playerArousalDelta > 0
      ? cmd.playerArousalDelta + (nextTempo === 'rough' && !isCooldownBeat ? 4 : nextTempo === 'gentle' && !isCooldownBeat ? -2 : 0)
      : cmd.playerArousalDelta;
  const playerDelta = rawPlayerBase > 0 ? Math.max(1, Math.round(rawPlayerBase * repeatMult)) : rawPlayerBase;

  const extraTags = !isCooldownBeat && nextTempo === 'rough' ? ['rough_pace'] : [];
  const allCmdTags = [...cmd.tags, ...extraTags];
  const orgasmedNames: string[] = [];

  for (const t of targets) {
    const lp = t.lifeProfile;
    let pBase = cmd.partnerArousalDelta;
    const tempoMatches = Boolean(!isCooldownBeat && lp?.preferredTempo && lp.preferredTempo !== 'any' && lp.preferredTempo === nextTempo);
    const tempoClashes = Boolean(!isCooldownBeat && lp?.preferredTempo && lp.preferredTempo !== 'any' && lp.preferredTempo !== nextTempo);
    if (tempoMatches) {
      syncTempoDeltaSum += 6;
      if (pBase > 0) pBase += 5;
    } else if (tempoClashes) {
      syncTempoDeltaSum -= 5;
      if (pBase > 0) pBase = Math.max(2, pBase - 4);
    }
    if (!isCooldownBeat && lp?.sensitiveSpots?.some((s) => allCmdTags.includes(s.toLowerCase())) && pBase > 0) {
      pBase += 6;
    }
    const pDelta = pBase > 0 ? Math.max(1, Math.round(pBase * repeatMult)) : pBase;
    if (cmd.isFinish) {
      if ((partnerArousal[t.id] ?? 0) >= 85) {
        partnerOrgasms[t.id] = (partnerOrgasms[t.id] ?? 0) + 1;
        partnerArousal[t.id] = 100;
        orgasmedNames.push(t.name.split(' ')[0]);
      } else {
        partnerArousal[t.id] = Math.min(99, clampBar((partnerArousal[t.id] ?? 0) + pDelta));
      }
    } else {
      partnerArousal[t.id] = clampBar((partnerArousal[t.id] ?? 0) + pDelta);
    }

    const disc = discoverMatchingTagsForNpc(t, allCmdTags, Boolean(cmd.isAftercare));
    if (tempoMatches && !disc.relationship.discoveredTempo) {
      disc.relationship.discoveredTempo = true;
      discoveryNotes.push(`Discovered ${t.name}'s preferred tempo: ${nextTempo}`);
    }
    discoveryNotes.push(...disc.notes);
    nextEntities[t.id] = { ...t, relationship: disc.relationship };
  }

  const syncDeltaTotal = cmd.syncDelta + Math.round(syncTempoDeltaSum / Math.max(1, targets.length));

  let playerOrgasms = workingScene.orgasmCount.player;
  let nextPlayerArousal: number;
  if (cmd.isFinish) {
    if (workingScene.playerArousal >= 85) {
      playerOrgasms += 1;
      nextPlayerArousal = 100;
      orgasmedNames.unshift('You');
    } else {
      nextPlayerArousal = Math.min(99, clampBar(workingScene.playerArousal + playerDelta));
    }
  } else {
    nextPlayerArousal = clampBar(workingScene.playerArousal + playerDelta);
  }

  // +1 rung/turn pacing guard unless pacing === 'direct'
  const desiredHeat = cmd.targetHeat;
  let nextHeat: HeatLevel = desiredHeat;
  if (workingScene.pacing !== 'direct' && desiredHeat > workingScene.heat + 1) {
    nextHeat = Math.min(3, workingScene.heat + 1) as HeatLevel;
  }
  const nextSceneState: ActiveExplicitSceneState['scene_state'] =
    cmd.isAftercare || (workingScene.scene_state === 'aftercare' && cmd.id === 'slow_down')
      ? 'aftercare'
      : 'active';

  const partialScene: ActiveExplicitSceneState = {
    ...workingScene,
    beatCount: workingScene.beatCount + 1,
    clothing,
    playerArousal: nextPlayerArousal,
    partnerArousal,
    orgasmCount: { player: playerOrgasms, partners: partnerOrgasms },
    sync: clampBar(workingScene.sync + Math.round(syncDeltaTotal * (syncDeltaTotal > 0 ? repeatMult : 1))),
    heat: nextHeat,
    stamina,
    lastActs: [...workingScene.lastActs, cmd.id].slice(-6),
    scene_state: nextSceneState,
    lastTags: allCmdTags,
    phase: 0,
    lastDiscoveryNote: discoveryNotes[0],
  };
  partialScene.phase = deriveExplicitPhase(partialScene);

  const fatigued = stamina <= 0;
  const nextLife = {
    ...life,
    energy: stamina,
    lateNightFatigue: fatigued ? true : life.lateNightFatigue,
    condition: computeCondition(life.mood, stamina, fatigued ? true : life.lateNightFatigue),
    activeScene: partialScene,
  };

  const partnerSummary = targets
    .map((t) => `${t.name.split(' ')[0]} ${partnerArousal[t.id]}`)
    .join(', ');
  const orgNote = orgasmedNames.length > 0 ? ` | Orgasm: ${orgasmedNames.join(', ')}` : '';
  const summary = `${cmd.label} (${nextTempo}${repeatMult < 1 ? `, ×${repeatMult}` : ''}) — You ${nextPlayerArousal} | ${partnerSummary} | Sync ${partialScene.sync} | Heat ${nextHeat}/3 | Stamina ${stamina}${orgNote}${fatigued ? ' (fatigued)' : ''}.`;

  return {
    ok: true,
    state: { ...state, entities: nextEntities, lifeSim: nextLife },
    summary,
    discoveryNotes,
    wrapped: false,
  };
}

export function endExplicitScene(
  state: GameStateSnapshot,
): { state: GameStateSnapshot; summary: string } {
  const life = state.lifeSim;
  const scene = life?.activeScene;
  if (!life || !scene) return { state, summary: 'No active explicit scene.' };

  const nextEntities = { ...state.entities };
  if (scene.beatCount > 0) {
    for (const id of scene.partnerIds) {
      const npc = nextEntities[id];
      if (!npc) continue;
      nextEntities[id] = {
        ...npc,
        relationship: {
          ...(npc.relationship ?? createInitialRelationship({ met: true })),
          hasExplicitScene: true,
        },
      };
    }
  }
  const fatigued = scene.stamina <= 0;
  const nextLife = {
    ...life,
    energy: clampBar(scene.stamina),
    lateNightFatigue: fatigued ? true : life.lateNightFatigue,
    condition: computeCondition(life.mood, clampBar(scene.stamina), fatigued ? true : life.lateNightFatigue),
    activeScene: null,
  };
  return {
    state: { ...state, entities: nextEntities, lifeSim: nextLife },
    summary: `Wrapped up explicit scene (Round ${scene.round}, Energy ${nextLife.energy}/${nextLife.maxEnergy}${fatigued ? ', fatigued' : ''}).`,
  };
}

export function buildIntimacyLockTag(npc: Entity, preTurnState: GameStateSnapshot): string {
  const res = canBeIntimate(npc, preTurnState);
  return `<intimacy_lock entity="${escapeXmlAttrOrText(npc.id)}" can_be_intimate="${res.allowed}" reasons="${escapeXmlAttrOrText(res.reasons.join(',') || 'none')}" />`;
}

/**
 * Compact volatile SEX VOICE LOCK + active scene MUST/DO NOT directives.
 * Emitted strictly in `blk_volatile_tail` ONLY while `activeScene` is open (never BP2).
 */
export function buildExplicitVolatileDirectives(
  scene: ActiveExplicitSceneState,
  state: GameStateSnapshot,
): string {
  const partners = scene.partnerIds
    .map((id) => state.entities[id])
    .filter((e): e is Entity => Boolean(e));

  const player = state.partyIds.map((id) => state.entities[id]).find((e) => e?.isPlayer);
  const clothLines = [
    player ? `player=${scene.clothing[player.id] ?? 'dressed'}` : null,
    ...partners.map((p) => `${escapeXmlAttrOrText(p.id)}=${scene.clothing[p.id] ?? 'dressed'}`),
  ]
    .filter(Boolean)
    .join(', ');

  const arousalLines = partners
    .map((p) => `${escapeXmlAttrOrText(p.id)}=${scene.partnerArousal[p.id] ?? 0}(org=${scene.orgasmCount.partners[p.id] ?? 0})`)
    .join(', ');

  const posLabel =
    scene.position === 'custom' && scene.customPosition?.trim()
      ? escapeXmlAttrOrText(scene.customPosition.trim())
      : escapeXmlAttrOrText(scene.position);

  const lines = [
    '<explicit_scene>',
    `Phase=${scene.phase}/4 | Round=${scene.round} | State=${scene.scene_state} | Tempo=${scene.tempo} | Position=${posLabel} | BeatLength=${scene.beatLength} | Pacing=${scene.pacing}`,
    `Heat=${scene.heat}/3 | Sync=${scene.sync} | Stamina=${scene.stamina} | PlayerArousal=${scene.playerArousal}(org=${scene.orgasmCount.player}) | Partners=[${arousalLines}]`,
    `Clothing=[${clothLines}] | Target=${escapeXmlAttrOrText(scene.targetId)}`,
    scene.scene_state === 'active'
      ? 'MUST narrate the explicit act directly using plain anatomical language matching the active position, clothing state, and heat rung.'
      : 'MUST focus on aftercare, cleanup, warmth, and pillow talk.',
    'DO NOT default to fade-to-black, euphemisms, safety lectures, or ending the scene before the player picks Wrap Up.',
    scene.stamina <= 20
      ? 'MUST show heavy fatigue, sweat, and slower breathing due to low Stamina.'
      : '',
  ].filter(Boolean);

  // Short volatile SEX VOICE LOCK / <sex_persona> — never emitted in BP2!
  const personaLines: string[] = [];
  for (const p of partners) {
    const lp = p.lifeProfile;
    if (!lp) continue;
    const escArr = (arr?: string[]) => (arr ?? []).map(escapeXmlAttrOrText).join(',');
    const parts = [
      `${escapeXmlAttrOrText(p.name)} (${escapeXmlAttrOrText(p.id)})`,
      `role=${escapeXmlAttrOrText(lp.sexRole ?? 'switch')}`,
      lp.preferredTempo ? `tempo=${escapeXmlAttrOrText(lp.preferredTempo)}` : null,
      lp.finishPref ? `finish=${escapeXmlAttrOrText(lp.finishPref)}` : null,
      lp.bedsideVoice ? `voice="${escapeXmlAttrOrText(lp.bedsideVoice.slice(0, 120))}"` : null,
      lp.sexHabits?.length ? `habits=[${escArr(lp.sexHabits)}]` : null,
      lp.turnOns?.length ? `turn_ons=[${escArr(lp.turnOns)}]` : null,
      lp.kinkTags?.length ? `kinks=[${escArr(lp.kinkTags)}]` : null,
      lp.dislikes?.length ? `dislikes=[${escArr(lp.dislikes)}]` : null,
      lp.sensitiveSpots?.length ? `spots=[${escArr(lp.sensitiveSpots)}]` : null,
      lp.anatomy ? `anatomy="${escapeXmlAttrOrText(lp.anatomy.slice(0, 140))}"` : null,
    ].filter(Boolean);
    personaLines.push(parts.join(' | '));
  }
  if (personaLines.length > 0) {
    lines.push('SEX VOICE LOCK:');
    lines.push(`<sex_persona>\n${personaLines.join('\n')}\n</sex_persona>`);
  }

  lines.push('</explicit_scene>');
  return lines.join('\n');
}
