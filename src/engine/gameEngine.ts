import {
  AdvantageMode,
  BountyQuest,
  CharacterSkillTree,
  CombatAnimEvent,
  DirectorNudge,
  DynamicEnemySpec,
  EncounterStakes,
  Entity,
  GameState,
  GameStateSnapshot,
  PendingRollRequest,
  PlayMode,
  PortraitRef,
  StoryArc,
  StoryArcStage,
  StoryClock,
  StoryDirectorState,
  UiPrefs,
  WorldNode,
  WorldPack,
} from '../types/game';
import { CompactionDraft, EMPTY_USAGE_TOTALS, ParsedTurnEnvelope, TurnUsageRecord } from '../types/llm';
import { Ruleset } from '../types/ruleset';
import { advanceClockMinutes, createInitialClock, restockShops } from './clock';
import {
  CodexDraftInput,
  createCodexEntry,
  deleteCodexEntry,
  updateCodexEntry,
} from './codex';
import { formatD20Formula } from './dice';
import { applyValidatedEnvelopeExtras } from './llmValidator';
import { applyDiscoverLocation, findWorldNode } from './worldNodes';
import type { DiscoverLocationInput } from './worldNodes';
import {
  autoInvestSkillPoints,
  ensureEntitySkillTree,
  equipSkillOnEntity,
  reorderEquippedSkillOnEntity,
  respecSkillTree,
  unequipSkillOnEntity,
  unlockSkillNode,
} from './skillTree';
import {
  addEnemiesToEncounter,
  appendFeed,
  applyGuardAction,
  beginAnimEventCapture,
  canReachBand,
  endAnimEventCapture,
  endCombatEarly,
  executePendingRollPurpose,
  getCombatant,
  getSkillDef,
  getWeaponRange,
  isEntitySilenced,
  isPlayerTurn,
  moveCombatantBand,
  processCurrentAndSubsequentTurns,
  requestPlayerRollOrExecute,
  resolveSkillWithRoll,
  startEncounter,
  useConsumableItem,
} from './combat';
import {
  addItemToInventory,
  buyShopItem,
  craftRecipe,
  equipItemOnEntity,
  rollLootTable,
  sellInventoryItem,
  unequipSlotOnEntity,
} from './inventory';
import { acceptBounty, applyQuestEventHook, DEFAULT_STORY_DIRECTOR, refreshBountyBoard } from './quests';
import {
  allocateStatPoints,
  computeRoleAutoStatDeltas,
  getItemDef,
  grantXp,
  recalculateEntityDerived,
} from './stats';

export type GameAction =
  | { type: 'TRAVEL'; toNodeId: string; allowFastTravel?: boolean }
  | { type: 'DISCOVER_LOCATION'; input: DiscoverLocationInput }
  | { type: 'TALK_AMBIENT'; npcId: string }
  | { type: 'REST_INN' }
  | { type: 'WAIT_MINUTES'; minutes: number }
  | {
      type: 'START_ENCOUNTER';
      mobIds?: string[];
      encounterLabel?: string;
      stakes?: EncounterStakes;
      enemies?: DynamicEnemySpec[];
    }
  | { type: 'ADD_ENEMIES'; enemies: DynamicEnemySpec[]; reason?: string }
  | { type: 'END_COMBAT'; outcome: 'fled' | 'yielded' | 'parley'; summary: string }
  | { type: 'CLEAR_BATTLE_REPORT' }
  | { type: 'ALLOCATE_STAT_POINTS'; entityId: string; deltas: Record<string, number> }
  | { type: 'AUTO_ALLOCATE_STATS'; entityId: string }
  | { type: 'SET_ENTITY_BUILD_MODE'; entityId: string; mode: 'manual' | 'auto' }
  | { type: 'SET_SKILL_TREE'; entityId: string; tree: CharacterSkillTree }
  | { type: 'UNLOCK_SKILL_NODE'; entityId: string; nodeId: string }
  | { type: 'EQUIP_SKILL'; entityId: string; skillId: string }
  | { type: 'UNEQUIP_SKILL'; entityId: string; skillId: string }
  | { type: 'REORDER_EQUIPPED_SKILL'; entityId: string; skillId: string; direction: 'left' | 'right' }
  | { type: 'RESPEC_SKILL_TREE'; entityId: string }
  | { type: 'UPDATE_STORY_DIRECTOR'; patch: Partial<StoryDirectorState> }
  | { type: 'SET_DIRECTOR_NUDGE'; nudge: DirectorNudge | null }
  | { type: 'ADD_STORY_CLOCK'; label: string; kind: StoryClock['kind']; segments: 4 | 6 | 8; onCompleteHint: string }
  | { type: 'TICK_STORY_CLOCK'; clockId: string; delta: number }
  | { type: 'DELETE_STORY_CLOCK'; clockId: string }
  | { type: 'ADD_CONTRACTS'; contracts: BountyQuest[] }
  | { type: 'GATHER' }
  | { type: 'OPEN_CHEST' }
  | { type: 'COMBAT_ATTACK'; targetId: string }
  | { type: 'COMBAT_SKILL'; skillId: string; targetId: string }
  | { type: 'COMBAT_GUARD' }
  | { type: 'COMBAT_MOVE'; direction: 'advance' | 'retreat' }
  | { type: 'COMBAT_FLEE' }
  | { type: 'USE_ITEM'; itemId: string; targetId: string }
  | { type: 'USE_SKILL_OOC'; actorId: string; skillId: string; targetId: string }
  | { type: 'RESOLVE_PENDING_ROLL'; advantageMode: AdvantageMode; enabledModifierIds: string[] }
  | { type: 'CANCEL_PENDING_ROLL' }
  | { type: 'EQUIP_ITEM'; entityId: string; itemId: string }
  | { type: 'UNEQUIP_SLOT'; entityId: string; slot: string }
  | { type: 'BUY_ITEM'; itemId: string }
  | { type: 'SELL_ITEM'; itemId: string }
  | { type: 'CRAFT_RECIPE'; recipeId: string }
  | { type: 'ACCEPT_BOUNTY'; questId: string }
  | { type: 'TURN_IN_BOUNTY'; questId: string }
  | { type: 'TOGGLE_GAMBIT'; entityId: string; gambitId: string }
  | { type: 'MOVE_GAMBIT'; entityId: string; gambitId: string; direction: 'up' | 'down' }
  | { type: 'TOGGLE_COMPANION'; entityId: string }
  | { type: 'SET_AUTO_ROLL'; enabled: boolean }
  | { type: 'SET_PLAY_MODE'; mode: PlayMode }
  | { type: 'SET_UI_PREFS'; patch: Partial<UiPrefs> }
  | {
      type: 'SET_PORTRAIT';
      targetKind: 'entity' | 'ambient' | 'mob';
      targetId: string;
      portraitId?: string;
      fit?: 'cover' | 'contain';
    }
  | { type: 'SET_NODE_BACKGROUND'; nodeId: string; backgroundId?: string }
  | { type: 'ADD_CODEX_ENTRY'; entry: CodexDraftInput }
  | { type: 'UPDATE_CODEX_ENTRY'; id: string; patch: Partial<CodexDraftInput> }
  | { type: 'DELETE_CODEX_ENTRY'; id: string }
  | { type: 'SEND_FREEFORM_MESSAGE'; text: string; targetId: string }
  | { type: 'SET_ENTITY_FIELD'; entityId: string; key: string; value: string }
  | { type: 'SET_ENTITY_PROFILE'; entityId: string; patch: Partial<import('../types/game').CharacterAppearance> }
  | { type: 'SET_PENDING_LLM_ROLL'; request: PendingRollRequest }
  | {
      type: 'APPLY_LLM_TURN';
      envelope: ParsedTurnEnvelope;
      usage?: TurnUsageRecord;
      usagePill?: string;
      inspectorId?: string;
    }
  | { type: 'RESET_CAMPAIGN_USAGE' }
  | { type: 'COMMIT_EXPANDED_NODE'; node: WorldNode; fromNodeId: string; travelMinutes: number }
  | {
      type: 'ADVANCE_STORY_ARC';
      arcId: string;
      completedSummary: string;
      consequenceFlags: Record<string, string>;
      arcCompleted: boolean;
      nextStage: StoryArcStage | null;
    }
  | { type: 'CREATE_STORY_ARC'; title: string; premise: string; firstObjective: string; arcType?: StoryArc['arcType']; deadlineDays?: number }
  | { type: 'RECRUIT_COMPANION'; entity: Entity; addToParty: boolean }
  | { type: 'APPLY_COMPACTION'; draft: CompactionDraft }
  | { type: 'IMPORT_CAMPAIGN_STATE'; imported: GameState }
  | { type: 'GOD_MODE_PATCH'; goldDelta?: number; healPartyFull?: boolean; advanceHours?: number }
  | { type: 'UNDO_LAST' }
  | { type: 'RESET_DEFEAT_TO_TOWN' }
  | { type: 'NEW_CAMPAIGN'; seed?: number };

export const DEFAULT_UI_PREFS: UiPrefs = {
  speechStyle: 'inline_tag',
  battleViewMode: 'stage',
};

/**
 * Safely upgrades older Milestone 1 / 2 IndexedDB saves in-place without losing progress.
 */
export function migrateGameState(raw: Partial<GameState> & Pick<GameState, 'campaignId' | 'rulesetId' | 'version'>): GameState {
  const full = raw as GameState;
  const migrateSnapshot = (snap: GameStateSnapshot): GameStateSnapshot => ({
    ...snap,
    playMode: snap.playMode === 'terse' || snap.playMode === 'narrative' ? snap.playMode : 'narrative',
    autoRoll: Boolean(snap.autoRoll),
    rngSeed: typeof snap.rngSeed === 'number' && Number.isFinite(snap.rngSeed) ? snap.rngSeed : 1,
    turnCount: typeof snap.turnCount === 'number' && Number.isFinite(snap.turnCount) ? snap.turnCount : 0,
    currentNodeId: typeof snap.currentNodeId === 'string' && snap.currentNodeId ? snap.currentNodeId : (snap.startNodeId ?? ''),
    visitedNodeIds: Array.isArray(snap.visitedNodeIds) ? snap.visitedNodeIds : [],
    dialogueFlags: Array.isArray(snap.dialogueFlags) ? snap.dialogueFlags : [],
    clock:
      snap.clock && typeof snap.clock === 'object' && typeof snap.clock.day === 'number'
        ? snap.clock
        : createInitialClock({ day: 1, hour: 9, minute: 0 }),
    currencies: snap.currencies && typeof snap.currencies === 'object' ? snap.currencies : { gold: 0 },
    partyIds: Array.isArray(snap.partyIds) ? snap.partyIds : [],
    benchedCompanionIds: Array.isArray(snap.benchedCompanionIds) ? snap.benchedCompanionIds : [],
    inventory: Array.isArray(snap.inventory) ? snap.inventory : [],
    shopStock: snap.shopStock && typeof snap.shopStock === 'object' ? snap.shopStock : {},
    bounties: Array.isArray(snap.bounties) ? snap.bounties : [],
    nodeGatherReadyDay: snap.nodeGatherReadyDay && typeof snap.nodeGatherReadyDay === 'object' ? snap.nodeGatherReadyDay : {},
    nodeChestLooted: snap.nodeChestLooted && typeof snap.nodeChestLooted === 'object' ? snap.nodeChestLooted : {},
    combat: snap.combat ?? null,
    pendingRoll: snap.pendingRoll ?? null,
    feed: Array.isArray(snap.feed) ? snap.feed : [],
    nextIdCounter: typeof snap.nextIdCounter === 'number' && Number.isFinite(snap.nextIdCounter) ? snap.nextIdCounter : 100,
    codex: Array.isArray(snap.codex) ? snap.codex : [],
    portraitOverrides: snap.portraitOverrides && typeof snap.portraitOverrides === 'object' ? snap.portraitOverrides : {},
    nodeBackgroundOverrides: snap.nodeBackgroundOverrides && typeof snap.nodeBackgroundOverrides === 'object' ? snap.nodeBackgroundOverrides : {},
    gameMode: snap.gameMode ?? 'rpg',
    worldPackId: snap.worldPackId ?? 'oakhaven_slice_v1',
    uiPrefs: {
      ...DEFAULT_UI_PREFS,
      ...(snap.uiPrefs ?? {}),
    },
    chapterSummaries: Array.isArray(snap.chapterSummaries) ? snap.chapterSummaries : [],
    campaignUsage: {
      ...EMPTY_USAGE_TOTALS,
      ...(snap.campaignUsage ?? {}),
    },
    dynamicNodes: Array.isArray(snap.dynamicNodes) ? snap.dynamicNodes : [],
    resolvedExitTargets: Array.isArray(snap.resolvedExitTargets) ? snap.resolvedExitTargets : [],
    storyArcs: Array.isArray(snap.storyArcs) ? snap.storyArcs : [],
    storyDirector: {
      ...DEFAULT_STORY_DIRECTOR,
      ...(snap.storyDirector ?? {}),
    },
    storyClocks: Array.isArray(snap.storyClocks) ? snap.storyClocks : [],
    dynamicItems: Array.isArray(snap.dynamicItems) ? snap.dynamicItems : [],
    ambientNpcState: snap.ambientNpcState && typeof snap.ambientNpcState === 'object' ? snap.ambientNpcState : {},
    lastBattleReport: snap.lastBattleReport ?? null,
    entities: Object.fromEntries(
      Object.entries(snap.entities ?? {}).map(([id, ent]) => [
        id,
        ent && !ent.isEnemy && !ent.skillTree ? ensureEntitySkillTree(ent) : ent,
      ]),
    ),
  });
  const base = migrateSnapshot(full);
  return {
    ...base,
    previousState: full.previousState ? migrateSnapshot(full.previousState) : null,
  };
}

export function stripPrevious(state: GameState): GameStateSnapshot {
  const { previousState: _, ...snapshot } = state;
  return structuredClone(snapshot);
}

export function createInitialGameState(
  ruleset: Ruleset,
  pack: WorldPack,
  options: { seed?: number; campaignId?: string; campaignName?: string } = {},
): GameState {
  const entities: Record<string, Entity> = {};
  for (const raw of pack.entities) {
    const entity: Entity = {
      ...raw,
      unspentStatPoints: raw.unspentStatPoints ?? 0,
      unspentSkillPoints: raw.unspentSkillPoints ?? 1,
      buildMode: raw.buildMode ?? (raw.isPlayer ? 'manual' : 'auto'),
      baseAttributes: { ...raw.baseAttributes },
      equipment: { ...raw.equipment },
      skillIds: [...raw.skillIds],
      gambits: raw.gambits.map((g) => ({ ...g })),
      derived: {},
      pools: { hp: 1, mp: 0 },
      cooldowns: {},
      statuses: [],
      downed: false,
      dead: false,
      deathSaves: { successes: 0, failures: 0 },
    };
    const withTree = entity.isEnemy ? entity : ensureEntitySkillTree(entity);
    entities[entity.id] = recalculateEntityDerived(withTree, ruleset, pack, { fillPools: true });
  }

  const clock = createInitialClock(pack.startClock);
  const initialBoard = refreshBountyBoard([], pack, clock.day, 1);

  const snapshot: GameStateSnapshot = {
    version: 1,
    campaignId: options.campaignId ?? 'camp_oakhaven_1',
    campaignName: options.campaignName ?? pack.name,
    rulesetId: ruleset.id,
    playMode: 'terse',
    autoRoll: false,
    rngSeed: options.seed ?? 20261227,
    turnCount: 0,
    currentNodeId: pack.startNodeId,
    visitedNodeIds: [pack.startNodeId],
    dialogueFlags: [],
    clock,
    currencies: { ...pack.startCurrencies },
    partyIds: [...pack.startPartyIds],
    benchedCompanionIds: [],
    entities,
    inventory: pack.startInventory.map((i) => ({ ...i })),
    shopStock: restockShops(pack),
    bounties: initialBoard.bounties,
    nodeGatherReadyDay: {},
    nodeChestLooted: {},
    combat: null,
    pendingRoll: null,
    feed: [],
    codex: [
      {
        id: 'codex_seed_oakhaven',
        title: 'Oakhaven Frontier Hub',
        category: 'location',
        summary: 'Safe frontier town linking the Adventurers’ Guild Hall, Ironworks & Apothecary, Sunlit Meadows, and Mossy Cavern.',
        keywords: ['Oakhaven', 'Inn', 'Guild Hall', 'Ironworks'],
        linkedEntityIds: ['npc_garrick', 'npc_mira'],
        visibility: 'player',
        pinned: true,
        sourceTurn: 0,
        updatedAt: Date.now(),
      },
    ],
    portraitOverrides: {},
    uiPrefs: { ...DEFAULT_UI_PREFS },
    chapterSummaries: [],
    campaignUsage: { ...EMPTY_USAGE_TOTALS },
    dynamicNodes: [],
    resolvedExitTargets: [],
    storyArcs: [
      {
        id: 'arc_collapsed_arch',
        title: 'Whispers Beyond the Arch',
        premise: 'Cold incense leaks through the collapsed archway deep inside Mossy Cavern.',
        status: 'active',
        arcType: 'mystery',
        involvedIds: ['pc_rowan', 'npc_garrick', 'npc_mira'],
        completedStageSummaries: [],
        clues: [],
        consequenceFlags: {},
        currentStage: {
          title: 'Rumor at the Frontier',
          summary: 'Town watch and Guild Hall speak of strange incense drifting out of the old cavern masonry.',
          objective: 'Investigate the Collapsed Archway beyond Mossy Cavern.',
          resolutionHint: 'Travel to Mossy Cavern and enter the uncharted exit, or advance this arc manually.',
        },
      },
    ],
    storyDirector: { ...DEFAULT_STORY_DIRECTOR },
    storyClocks: [],
    nextIdCounter: initialBoard.nextIdCounter,
  };

  const startNode = pack.nodes.find((n) => n.id === pack.startNodeId);
  const withIntro = appendFeed(
    snapshot,
    'narration',
    `After days on the frontier road, you reach ${startNode?.name ?? pack.startNodeId} with Garrick, a steadfast tank, and Mira, a resourceful healer.\n\nBeyond the town lanterns, old roads lead into wild country—and something beneath the hills is stirring. Your story is yours to shape.`,
    { pills: ['Your story begins', 'Offline ready'] },
  );

  return {
    ...withIntro,
    previousState: null,
  };
}

function withSnapshot(
  prev: GameState,
  nextSnapshot: GameStateSnapshot,
  countTurn = true,
): GameState {
  return {
    ...nextSnapshot,
    turnCount: countTurn ? prev.turnCount + 1 : nextSnapshot.turnCount,
    previousState: stripPrevious(prev),
  };
}

export function dispatchGameActionWithEvents(
  state: GameState,
  action: GameAction,
  ruleset: Ruleset,
  pack: WorldPack,
): { state: GameState; events: CombatAnimEvent[] } {
  beginAnimEventCapture();
  try {
    const nextState = dispatchGameAction(state, action, ruleset, pack);
    const events = endAnimEventCapture();
    return { state: nextState, events };
  } catch (err) {
    endAnimEventCapture();
    throw err;
  }
}

export function dispatchGameAction(
  state: GameState,
  action: GameAction,
  ruleset: Ruleset,
  pack: WorldPack,
): GameState {
  if (action.type === 'NEW_CAMPAIGN') {
    return createInitialGameState(ruleset, pack, { seed: action.seed ?? Date.now() });
  }

  if (action.type === 'UNDO_LAST') {
    if (!state.previousState) return state;
    const restored = appendFeed(state.previousState, 'system', '↩ Reverted last turn (previousState).', {
      pills: ['Undo'],
    });
    return {
      ...restored,
      previousState: null,
    };
  }

  if (action.type === 'SET_AUTO_ROLL') {
    return { ...state, autoRoll: action.enabled };
  }

  if (action.type === 'SET_PLAY_MODE') {
    return { ...state, playMode: action.mode };
  }

  if (action.type === 'SET_UI_PREFS') {
    return {
      ...state,
      uiPrefs: {
        ...DEFAULT_UI_PREFS,
        ...(state.uiPrefs ?? {}),
        ...action.patch,
      },
    };
  }

  if (action.type === 'SET_PORTRAIT') {
    const nextOverrides: Record<string, PortraitRef> = { ...(state.portraitOverrides ?? {}) };
    const nextEntities = { ...state.entities };
    let nextCombat = state.combat;

    if (action.portraitId) {
      const ref: PortraitRef = {
        portraitId: action.portraitId,
        fit: action.fit ?? nextOverrides[action.targetId]?.fit ?? 'cover',
      };
      nextOverrides[action.targetId] = ref;
      if (action.targetKind === 'entity' && nextEntities[action.targetId]) {
        nextEntities[action.targetId] = {
          ...nextEntities[action.targetId],
          portraitId: ref.portraitId,
          portraitFit: ref.fit,
        };
      }
      if (action.targetKind === 'mob' && nextCombat) {
        const nextEnemies = { ...nextCombat.enemies };
        for (const [eid, enemy] of Object.entries(nextEnemies)) {
          if (eid === action.targetId || eid.startsWith(`${action.targetId}#`)) {
            nextEnemies[eid] = { ...enemy, portraitId: ref.portraitId, portraitFit: ref.fit };
          }
        }
        nextCombat = { ...nextCombat, enemies: nextEnemies };
      }
    } else {
      delete nextOverrides[action.targetId];
      if (action.targetKind === 'entity' && nextEntities[action.targetId]) {
        nextEntities[action.targetId] = {
          ...nextEntities[action.targetId],
          portraitId: undefined,
          portraitFit: undefined,
        };
      }
      if (action.targetKind === 'mob' && nextCombat) {
        const nextEnemies = { ...nextCombat.enemies };
        for (const [eid, enemy] of Object.entries(nextEnemies)) {
          if (eid === action.targetId || eid.startsWith(`${action.targetId}#`)) {
            nextEnemies[eid] = { ...enemy, portraitId: undefined, portraitFit: undefined };
          }
        }
        nextCombat = { ...nextCombat, enemies: nextEnemies };
      }
    }

    return {
      ...state,
      portraitOverrides: nextOverrides,
      entities: nextEntities,
      combat: nextCombat,
    };
  }

  if (action.type === 'SET_NODE_BACKGROUND') {
    const nextBg = { ...(state.nodeBackgroundOverrides ?? {}) };
    if (action.backgroundId) {
      nextBg[action.nodeId] = action.backgroundId;
    } else {
      delete nextBg[action.nodeId];
    }
    const nextDynamic = (state.dynamicNodes ?? []).map((n) =>
      n.id === action.nodeId ? { ...n, backgroundId: action.backgroundId } : n,
    );
    return {
      ...state,
      nodeBackgroundOverrides: nextBg,
      dynamicNodes: nextDynamic,
    };
  }

  if (action.type === 'ADD_CODEX_ENTRY') {
    const res = createCodexEntry(state.codex ?? [], action.entry, state.nextIdCounter);
    return {
      ...state,
      codex: res.entries,
      nextIdCounter: res.nextIdCounter,
    };
  }

  if (action.type === 'UPDATE_CODEX_ENTRY') {
    return {
      ...state,
      codex: updateCodexEntry(state.codex ?? [], action.id, action.patch),
    };
  }

  if (action.type === 'DELETE_CODEX_ENTRY') {
    return {
      ...state,
      codex: deleteCodexEntry(state.codex ?? [], action.id),
    };
  }

  if (action.type === 'SET_ENTITY_FIELD') {
    const ent = state.entities[action.entityId];
    if (!ent) return state;
    const updated: Entity = {
      ...ent,
      customFields: { ...(ent.customFields ?? {}), [action.key]: action.value },
    };
    if (action.key === 'voice') updated.voice = action.value;
    if (action.key === 'never') updated.never = action.value;
    if (action.key === 'mood') updated.mood = action.value;
    if (action.key === 'samples') {
      updated.samples = action.value
        .split('|')
        .map((s) => s.trim())
        .filter(Boolean);
    }
    return {
      ...state,
      entities: { ...state.entities, [ent.id]: updated },
    };
  }

  if (action.type === 'SET_ENTITY_PROFILE') {
    const ent = state.entities[action.entityId];
    if (!ent) return state;
    const mergedProfile = { ...(ent.profile ?? {}), ...action.patch };
    const updated: Entity = {
      ...ent,
      profile: mergedProfile,
      age: action.patch.age !== undefined ? action.patch.age || undefined : ent.age,
    };
    return {
      ...state,
      entities: { ...state.entities, [ent.id]: updated },
    };
  }

  if (action.type === 'ALLOCATE_STAT_POINTS') {
    const ent = state.entities[action.entityId];
    if (!ent) return state;
    const res = allocateStatPoints(ent, action.deltas, ruleset, pack);
    if (!res.ok) {
      return withSnapshot(state, appendFeed(stripPrevious(state), 'warning', res.error), false);
    }
    const base = stripPrevious(state);
    let next: GameStateSnapshot = {
      ...base,
      entities: { ...base.entities, [ent.id]: res.entity },
    };
    next = appendFeed(next, 'system', `${ent.name} allocated ${res.spent} stat point${res.spent === 1 ? '' : 's'}.`, {
      pills: [`+${res.spent} Stats`],
    });
    return withSnapshot(state, next, false);
  }

  if (action.type === 'AUTO_ALLOCATE_STATS') {
    const ent = state.entities[action.entityId];
    const pts = Math.max(0, Math.floor(ent?.unspentStatPoints ?? 0));
    if (!ent || pts === 0) return state;
    const deltas = computeRoleAutoStatDeltas(ent.role, pts, ruleset);
    const res = allocateStatPoints(ent, deltas, ruleset, pack);
    if (!res.ok) return state;
    const base = stripPrevious(state);
    let next: GameStateSnapshot = {
      ...base,
      entities: { ...base.entities, [ent.id]: res.entity },
    };
    next = appendFeed(next, 'system', `${ent.name} auto-assigned ${res.spent} stat point${res.spent === 1 ? '' : 's'} (${ent.role}).`, {
      pills: ['Auto-Assign'],
    });
    return withSnapshot(state, next, false);
  }

  if (action.type === 'SET_ENTITY_BUILD_MODE') {
    const ent = state.entities[action.entityId];
    if (!ent) return state;
    return {
      ...state,
      entities: {
        ...state.entities,
        [ent.id]: { ...ent, buildMode: action.mode },
      },
    };
  }

  if (action.type === 'SET_SKILL_TREE') {
    const ent = state.entities[action.entityId];
    if (!ent) return state;
    const updated = recalculateEntityDerived({ ...ent, skillTree: action.tree }, ruleset, pack);
    return {
      ...state,
      entities: { ...state.entities, [ent.id]: updated },
    };
  }

  if (action.type === 'UNLOCK_SKILL_NODE') {
    const ent = state.entities[action.entityId];
    if (!ent) return state;
    const res = unlockSkillNode(ent, action.nodeId, ruleset, pack);
    if (!res.ok) {
      return withSnapshot(state, appendFeed(stripPrevious(state), 'warning', res.error), false);
    }
    const base = stripPrevious(state);
    let next: GameStateSnapshot = {
      ...base,
      entities: { ...base.entities, [ent.id]: res.entity },
    };
    next = appendFeed(next, 'system', `${ent.name} unlocked ${res.node.name} (Tier ${res.node.tier} ${res.node.kind}).`, {
      pills: ['Skill Unlocked'],
    });
    return withSnapshot(state, next, false);
  }

  if (action.type === 'EQUIP_SKILL') {
    const ent = state.entities[action.entityId];
    if (!ent) return state;
    const res = equipSkillOnEntity(ent, action.skillId);
    if (!res.ok) {
      return withSnapshot(state, appendFeed(stripPrevious(state), 'warning', res.error), false);
    }
    return {
      ...state,
      entities: { ...state.entities, [ent.id]: res.entity },
    };
  }

  if (action.type === 'UNEQUIP_SKILL') {
    const ent = state.entities[action.entityId];
    if (!ent) return state;
    return {
      ...state,
      entities: { ...state.entities, [ent.id]: unequipSkillOnEntity(ent, action.skillId) },
    };
  }

  if (action.type === 'REORDER_EQUIPPED_SKILL') {
    const ent = state.entities[action.entityId];
    if (!ent) return state;
    return {
      ...state,
      entities: {
        ...state.entities,
        [ent.id]: reorderEquippedSkillOnEntity(ent, action.skillId, action.direction),
      },
    };
  }

  if (action.type === 'RESPEC_SKILL_TREE') {
    const ent = state.entities[action.entityId];
    if (!ent) return state;
    const base = stripPrevious(state);
    const updated = respecSkillTree(ent, ruleset, pack);
    let next: GameStateSnapshot = {
      ...base,
      entities: { ...base.entities, [ent.id]: updated },
    };
    next = appendFeed(next, 'system', `${ent.name} reset their skill tree (${updated.unspentSkillPoints ?? 0} SP available).`, {
      pills: ['Respec'],
    });
    return withSnapshot(state, next, false);
  }

  if (action.type === 'IMPORT_CAMPAIGN_STATE') {
    return migrateGameState(action.imported);
  }

  if (action.type === 'RESET_CAMPAIGN_USAGE') {
    return {
      ...state,
      campaignUsage: { ...EMPTY_USAGE_TOTALS },
    };
  }

  if (action.type === 'DISCOVER_LOCATION') {
    if (state.pendingRoll || state.combat?.active) return state;
    const base = stripPrevious(state);
    const res = applyDiscoverLocation(base, pack, action.input);
    let next = res.state;
    if (res.entered && res.nodeId) {
      const minutes = Math.max(5, Math.min(1440, Math.round(action.input.travelMinutes ?? 10)));
      const clockRes = advanceClockMinutes(next, minutes, ruleset, pack);
      next = clockRes.state;
      const hook = applyQuestEventHook(next.bounties, 'onNodeEntered', res.nodeId, 1);
      next = { ...next, bounties: hook.bounties };
      const node = findWorldNode(pack, next, res.nodeId);
      next = appendFeed(
        next,
        'narration',
        `Discovered ${res.nodeName}. ${node?.description ?? ''}`.trim(),
        { pills: ['Discovered', node?.safeZone ? 'Safe Zone' : 'Danger Zone'] },
      );
      for (const qm of hook.updates) next = appendFeed(next, 'quest', qm, { pills: ['Quest Updated'] });
      return withSnapshot(state, next, true);
    }
    if (res.exitAdded) {
      next = appendFeed(
        next,
        'system',
        `Charted path to ${res.nodeName}. Tap it in Travel or World to explore.`,
        { pills: ['Path Charted'] },
      );
      return withSnapshot(state, next, false);
    }
    if (res.warning) {
      next = appendFeed(next, 'warning', res.warning);
      return withSnapshot(state, next, false);
    }
    return state;
  }

  if (action.type === 'COMMIT_EXPANDED_NODE') {
    if (state.pendingRoll || state.combat?.active) return state;
    const safeTravelMinutes = Math.max(5, Math.min(1440, Math.round(action.travelMinutes)));
    const base = stripPrevious(state);
    const fromNodeRaw = findWorldNode(pack, base, action.fromNodeId);
    const hasBackExit = action.node.exits.some((e) => e.toNodeId === action.fromNodeId);
    const committedNode: WorldNode =
      fromNodeRaw && !hasBackExit
        ? {
            ...action.node,
            exits: [
              { toNodeId: fromNodeRaw.id, label: fromNodeRaw.name, travelMinutes: safeTravelMinutes },
              ...action.node.exits,
            ],
          }
        : action.node;
    const exists = (base.dynamicNodes ?? []).some((n) => n.id === committedNode.id);
    const dynamicNodes = exists
      ? base.dynamicNodes.map((n) => (n.id === committedNode.id ? committedNode : n))
      : [...(base.dynamicNodes ?? []), committedNode];
    const resolvedExitTargets = (base.resolvedExitTargets ?? []).includes(committedNode.id)
      ? base.resolvedExitTargets
      : [...(base.resolvedExitTargets ?? []), committedNode.id];
    const visited = base.visitedNodeIds.includes(committedNode.id)
      ? base.visitedNodeIds
      : [...base.visitedNodeIds, committedNode.id];
    const clockRes = advanceClockMinutes(base, safeTravelMinutes, ruleset, pack);
    let next: GameStateSnapshot = {
      ...clockRes.state,
      dynamicNodes,
      resolvedExitTargets,
      currentNodeId: committedNode.id,
      visitedNodeIds: visited,
    };
    next = appendFeed(
      next,
      'narration',
      `Discovered uncharted location: ${committedNode.name}! ${committedNode.description}`,
      { pills: ['Fog-of-War Expanded', committedNode.safeZone ? 'Safe Zone' : 'Danger Zone'] },
    );
    return withSnapshot(state, next, true);
  }

  if (action.type === 'CREATE_STORY_ARC') {
    if (state.pendingRoll || state.combat?.active) return state;
    const base = stripPrevious(state);
    const arc: StoryArc = {
      id: `arc_${base.nextIdCounter}`,
      title: action.title.trim() || 'New Story Arc',
      premise: action.premise.trim() || 'An unfolding mystery in this world.',
      status: 'active',
      arcType: action.arcType ?? 'main',
      involvedIds: [...base.partyIds],
      completedStageSummaries: [],
      clues: [],
      deadlineDay: action.deadlineDays ? base.clock.day + Math.max(1, Math.round(action.deadlineDays)) : undefined,
      consequenceFlags: {},
      currentStage: {
        title: 'Opening Beat',
        summary: action.premise.trim() || 'The trail begins.',
        objective: action.firstObjective.trim() || 'Investigate the first lead.',
      },
    };
    let next: GameStateSnapshot = {
      ...base,
      storyArcs: [arc, ...(base.storyArcs ?? [])],
      nextIdCounter: base.nextIdCounter + 1,
    };
    next = appendFeed(next, 'quest', `Started Story Arc: ${arc.title}`, { pills: ['Story Arc'] });
    return withSnapshot(state, next, false);
  }

  if (action.type === 'ADVANCE_STORY_ARC') {
    if (state.pendingRoll || state.combat?.active) return state;
    const base = stripPrevious(state);
    const targetArc = (base.storyArcs ?? []).find((arc) => arc.id === action.arcId);
    if (!targetArc) return state;
    const arcs = (base.storyArcs ?? []).map((arc) => {
      if (arc.id !== action.arcId) return arc;
      return {
        ...arc,
        status: action.arcCompleted ? ('completed' as const) : ('active' as const),
        completedStageSummaries: [...arc.completedStageSummaries, action.completedSummary],
        consequenceFlags: { ...arc.consequenceFlags, ...action.consequenceFlags },
        currentStage: action.arcCompleted ? null : action.nextStage,
      };
    });
    const updatedArc = arcs.find((a) => a.id === action.arcId);
    const curDir = base.storyDirector ?? DEFAULT_STORY_DIRECTOR;
    let next: GameStateSnapshot = {
      ...base,
      storyArcs: arcs,
      storyDirector: { ...curDir, turnsSinceArcBeat: 0 },
    };
    next = appendFeed(
      next,
      'quest',
      action.arcCompleted
        ? `Story Arc Completed: ${updatedArc?.title ?? ''}! ${action.completedSummary}`
        : `Director Beat (${updatedArc?.title ?? ''}): Next stage → ${action.nextStage?.title ?? ''}.`,
      { pills: [action.arcCompleted ? 'Arc Complete' : 'Director Beat'] },
    );
    return withSnapshot(state, next, true);
  }

  if (action.type === 'UPDATE_STORY_DIRECTOR') {
    const base = stripPrevious(state);
    const curDir = base.storyDirector ?? DEFAULT_STORY_DIRECTOR;
    return withSnapshot(
      state,
      {
        ...base,
        storyDirector: { ...curDir, ...action.patch },
      },
      false,
    );
  }

  if (action.type === 'SET_DIRECTOR_NUDGE') {
    const base = stripPrevious(state);
    const curDir = base.storyDirector ?? DEFAULT_STORY_DIRECTOR;
    return withSnapshot(
      state,
      {
        ...base,
        storyDirector: { ...curDir, pendingNudge: action.nudge },
      },
      false,
    );
  }

  if (action.type === 'ADD_STORY_CLOCK') {
    const base = stripPrevious(state);
    const label = action.label.trim();
    if (!label) return state;
    const clock: StoryClock = {
      id: `clk_${base.nextIdCounter}`,
      label,
      kind: action.kind,
      filled: 0,
      segments: action.segments,
      onCompleteHint: action.onCompleteHint.trim() || `${label} reaches a turning point.`,
      completed: false,
    };
    let next: GameStateSnapshot = {
      ...base,
      storyClocks: [...(base.storyClocks ?? []), clock],
      nextIdCounter: base.nextIdCounter + 1,
    };
    next = appendFeed(next, 'system', `Clock started: ${clock.label} (0/${clock.segments}).`, {
      pills: ['Story Clock'],
    });
    return withSnapshot(state, next, false);
  }

  if (action.type === 'TICK_STORY_CLOCK') {
    const base = stripPrevious(state);
    const clocks = [...(base.storyClocks ?? [])];
    const idx = clocks.findIndex((c) => c.id === action.clockId);
    if (idx === -1) return state;
    const target = clocks[idx];
    const filled = Math.max(0, Math.min(target.segments, target.filled + Math.round(action.delta)));
    const completed = filled >= target.segments;
    clocks[idx] = { ...target, filled, completed };
    let next: GameStateSnapshot = { ...base, storyClocks: clocks };
    if (completed && !target.completed) {
      next = appendFeed(
        next,
        'warning',
        `Clock filled: ${target.label} (${filled}/${target.segments}) — ${target.onCompleteHint}`,
        { pills: ['Clock Triggered'] },
      );
    }
    return withSnapshot(state, next, false);
  }

  if (action.type === 'DELETE_STORY_CLOCK') {
    const base = stripPrevious(state);
    return withSnapshot(
      state,
      {
        ...base,
        storyClocks: (base.storyClocks ?? []).filter((c) => c.id !== action.clockId),
      },
      false,
    );
  }

  if (action.type === 'ADD_CONTRACTS') {
    if (state.pendingRoll || state.combat?.active) return state;
    const base = stripPrevious(state);
    const existingTitles = new Set((base.bounties ?? []).map((q) => q.title.trim().toLowerCase()));
    const fresh = action.contracts.filter((c) => !existingTitles.has(c.title.trim().toLowerCase()));
    if (fresh.length === 0) return state;
    let counter = base.nextIdCounter;
    const normalized = fresh.map((c) => {
      const id = `q_${counter++}`;
      return { ...c, id, templateId: c.templateId || `dyn_${id}` };
    });
    let next: GameStateSnapshot = {
      ...base,
      bounties: [...normalized, ...(base.bounties ?? [])],
      nextIdCounter: counter,
    };
    next = appendFeed(next, 'quest', `Added ${normalized.length} local contract${normalized.length === 1 ? '' : 's'}.`, {
      pills: ['Contracts'],
    });
    return withSnapshot(state, next, false);
  }

  if (action.type === 'RECRUIT_COMPANION') {
    if (state.pendingRoll || state.combat?.active) return state;
    const base = stripPrevious(state);
    if (base.entities[action.entity.id] || base.partyIds.includes(action.entity.id)) {
      return withSnapshot(
        state,
        appendFeed(base, 'warning', `${action.entity.name} is already in your roster.`),
        false,
      );
    }
    const addNow = action.addToParty && base.partyIds.length < 6;
    const nextEntities = { ...base.entities, [action.entity.id]: action.entity };
    const nextParty = addNow
      ? [...base.partyIds, action.entity.id]
      : base.partyIds;
    const nextBench = addNow
      ? base.benchedCompanionIds
      : [...base.benchedCompanionIds, action.entity.id];
    let next: GameStateSnapshot = {
      ...base,
      entities: nextEntities,
      partyIds: nextParty,
      benchedCompanionIds: nextBench,
    };
    next = appendFeed(
      next,
      'system',
      `Recruited Tier 2 Companion: ${action.entity.name} (${action.entity.role}, Lv ${action.entity.level})!`,
      { pills: [addNow ? 'Joined Party' : 'Benched'] },
    );
    return withSnapshot(state, next, true);
  }

  if (action.type === 'APPLY_COMPACTION') {
    if (state.pendingRoll || state.combat?.active) return state;
    const base = stripPrevious(state);
    const { draft } = action;
    const safeRemoveCount = Math.max(0, Math.min(Math.floor(draft.removeCount), base.feed.length));
    const remainingFeed = base.feed.slice(safeRemoveCount);
    let next: GameStateSnapshot = {
      ...base,
      feed: remainingFeed,
      chapterSummaries: [...(base.chapterSummaries ?? []), draft.chapterSummary.trim()].filter(Boolean),
    };
    let savedCodexCount = 0;
    for (const fact of draft.proposedCodex) {
      if (!fact.accepted) continue;
      const res = createCodexEntry(
        next.codex ?? [],
        {
          title: fact.title,
          category: fact.category,
          summary: fact.summary,
          keywords: fact.keywords,
          linkedEntityIds: fact.linkedEntityIds,
          visibility: fact.visibility,
          pinned: fact.pinned,
          sourceTurn: base.turnCount,
        },
        next.nextIdCounter,
      );
      next = { ...next, codex: res.entries, nextIdCounter: res.nextIdCounter };
      savedCodexCount++;
    }
    let savedMemCount = 0;
    for (const mem of draft.proposedMemories) {
      if (!mem.accepted) continue;
      const ent = next.entities[mem.entityId];
      if (!ent) continue;
      const entry = {
        id: `mem_${next.nextIdCounter}`,
        nodeId: next.currentNodeId,
        text: mem.note.trim().slice(0, 180),
        day: next.clock.day,
      };
      next = {
        ...next,
        entities: {
          ...next.entities,
          [ent.id]: { ...ent, memoryNotes: [...(ent.memoryNotes ?? []), entry].slice(-12) },
        },
        nextIdCounter: next.nextIdCounter + 1,
      };
      savedMemCount++;
    }
    next = appendFeed(
      next,
      'system',
      `Compacted ${draft.removeCount} messages into Chapter ${next.chapterSummaries.length}.`,
      {
        pills: [
          `-${draft.removeCount} msgs`,
          savedCodexCount ? `+${savedCodexCount} Codex` : '0 Codex',
          savedMemCount ? `+${savedMemCount} Mem` : '0 Mem',
        ],
      },
    );
    return withSnapshot(state, next, false);
  }

  if (action.type === 'GOD_MODE_PATCH') {
    if (state.pendingRoll || state.combat?.active) {
      return withSnapshot(
        state,
        appendFeed(stripPrevious(state), 'warning', 'God Mode edits are disabled during active combat or a pending roll.'),
        false,
      );
    }
    const base = stripPrevious(state);
    let next = base;
    const notes: string[] = [];
    if (action.goldDelta) {
      const nextGold = Math.max(0, (next.currencies.gold ?? 0) + action.goldDelta);
      next = { ...next, currencies: { ...next.currencies, gold: nextGold } };
      notes.push(`Gold ${action.goldDelta >= 0 ? `+${action.goldDelta}` : action.goldDelta}`);
    }
    if (action.healPartyFull) {
      const nextEntities = { ...next.entities };
      for (const id of next.partyIds) {
        const ent = nextEntities[id];
        if (!ent) continue;
        nextEntities[id] = {
          ...ent,
          downed: false,
          dead: false,
          statuses: [],
          cooldowns: {},
          pools: { hp: ent.derived.max_hp ?? ent.pools.hp, mp: ent.derived.max_mp ?? ent.pools.mp },
        };
      }
      next = { ...next, entities: nextEntities };
      notes.push('Full Heal/MP');
    }
    if (action.advanceHours) {
      const res = advanceClockMinutes(next, action.advanceHours * 60, ruleset, pack);
      next = res.state;
      notes.push(`+${action.advanceHours}h`);
    }
    if (notes.length > 0) {
      next = appendFeed(next, 'system', `God Mode edit: ${notes.join(', ')}.`, { pills: ['God Mode'] });
    }
    return withSnapshot(state, next, false);
  }

  if (action.type === 'CLEAR_BATTLE_REPORT') {
    return {
      ...state,
      lastBattleReport: null,
    };
  }

  if (action.type === 'SET_PENDING_LLM_ROLL') {
    if (state.pendingRoll || state.combat?.active) return state;
    return {
      ...state,
      pendingRoll: action.request,
    };
  }

  if (action.type === 'APPLY_LLM_TURN') {
    if (state.pendingRoll) return state;
    let next = stripPrevious(state);
    const warnings: string[] = [];
    const isRpgMode = (next.gameMode ?? 'rpg') === 'rpg';
    const MID_BATTLE_LLM_OPS = new Set([
      'add_enemies',
      'end_combat',
      'attack',
      'skill',
      'guard',
      'move',
      'flee',
      'ad_hoc_action',
    ]);

    // Execute standard deterministic engine ops via the same action pipeline
    let hadStartEncounter = false;
    let hadAdvanceArc = false;
    const sanitizedOps = [];
    for (const op of action.envelope.engine_ops) {
      if (op.op === 'start_encounter' && !isRpgMode) {
        warnings.push(`Skipped start_encounter (combat is only enabled in RPG mode)`);
        continue;
      }
      if (MID_BATTLE_LLM_OPS.has(op.op)) {
        warnings.push(
          isRpgMode
            ? `Skipped ${op.op} (battles are played directly inside BattleStage)`
            : `Skipped ${op.op} (combat is only enabled in RPG mode)`,
        );
        continue;
      }
      if (op.op === 'start_encounter') hadStartEncounter = true;
      if (op.op === 'advance_story_arc') hadAdvanceArc = true;
      sanitizedOps.push(op);
      if (
        op.op === 'discover_location' ||
        op.op === 'grant_affinity' ||
        op.op === 'add_npc_memory' ||
        op.op === 'adjust_hp' ||
        op.op === 'adjust_mp' ||
        op.op === 'start_story_arc' ||
        op.op === 'advance_story_arc' ||
        op.op === 'create_contract' ||
        op.op === 'progress_contract' ||
        op.op === 'complete_contract' ||
        op.op === 'start_clock' ||
        op.op === 'tick_clock' ||
        op.op === 'grant_item' ||
        op.op === 'remove_item' ||
        op.op === 'adjust_currency' ||
        op.op === 'equip_item' ||
        op.op === 'register_shop' ||
        op.op === 'spawn_npc' ||
        op.op === 'recruit_companion' ||
        op.op === 'leave_party' ||
        op.op === 'set_mood' ||
        op.op === 'apply_status' ||
        op.op === 'clear_status' ||
        op.op === 'set_flag' ||
        op.op === 'advance_time' ||
        op.op === 'rest' ||
        op.op === 'grant_xp'
      ) {
        continue; // handled inside applyValidatedEnvelopeExtras below
      }
      const resolveCombatTargetId = (rawTarget: string): string => {
        if (getCombatant(next, rawTarget)) return rawTarget;
        const low = rawTarget.trim().toLowerCase();
        if (low === 'player' || low === 'protagonist' || low === 'self') {
          return next.partyIds.map((id) => next.entities[id]).find((e) => e?.isPlayer)?.id ?? rawTarget;
        }
        const enemyMatch = next.combat?.active
          ? Object.values(next.combat.enemies).find((e) => !e.dead && e.name.toLowerCase() === low)
          : undefined;
        if (enemyMatch) return enemyMatch.id;
        const allyMatch = Object.values(next.entities).find((e) => e.name.toLowerCase() === low);
        return allyMatch?.id ?? rawTarget;
      };
      const resolveSkillId = (rawSkill: string): string => {
        const player = next.partyIds.map((id) => next.entities[id]).find((e) => e?.isPlayer);
        if (getSkillDef(pack, rawSkill, next.combat, player)) return rawSkill;
        const low = rawSkill.trim().toLowerCase();
        const candidateIds = player?.equippedSkillIds?.length
          ? player.equippedSkillIds
          : player?.skillIds ?? [];
        for (const sid of candidateIds) {
          const def = getSkillDef(pack, sid, next.combat, player);
          if (def && def.name.toLowerCase() === low) return def.id;
        }
        const packMatch = pack.skills.find((s) => s.name.toLowerCase() === low);
        return packMatch?.id ?? rawSkill;
      };
      const resolveItemId = (rawItem: string): string => {
        const allItems = [...pack.items, ...(next.dynamicItems ?? [])];
        const low = rawItem.trim().toLowerCase();
        const found = allItems.find((i) => i.id === rawItem || i.name.toLowerCase() === low);
        return found?.id ?? rawItem;
      };
      const mapped: GameAction | null = (() => {
        switch (op.op) {
          case 'travel':
            return { type: 'TRAVEL', toNodeId: op.toNodeId };
          case 'start_encounter':
            return {
              type: 'START_ENCOUNTER',
              mobIds: op.mobIds,
              encounterLabel: op.encounterLabel,
              stakes: op.stakes,
              enemies: op.enemies,
            };
          case 'add_enemies':
            return { type: 'ADD_ENEMIES', enemies: op.enemies, reason: op.reason };
          case 'end_combat':
            return { type: 'END_COMBAT', outcome: op.outcome, summary: op.summary };
          case 'attack':
            return { type: 'COMBAT_ATTACK', targetId: resolveCombatTargetId(op.targetId) };
          case 'skill':
            return {
              type: 'COMBAT_SKILL',
              skillId: resolveSkillId(op.skillId),
              targetId: resolveCombatTargetId(op.targetId),
            };
          case 'guard':
            return { type: 'COMBAT_GUARD' };
          case 'move':
            return { type: 'COMBAT_MOVE', direction: op.direction };
          case 'flee':
            return { type: 'COMBAT_FLEE' };
          case 'use_item':
            return {
              type: 'USE_ITEM',
              itemId: resolveItemId(op.itemId),
              targetId: op.targetId ? resolveCombatTargetId(op.targetId) : next.partyIds[0],
            };
          case 'talk_ambient':
            return { type: 'TALK_AMBIENT', npcId: op.npcId };
          case 'accept_bounty':
            return { type: 'ACCEPT_BOUNTY', questId: op.questId };
          default:
            return null;
        }
      })();
      if (!mapped) continue;
      const beforeFeedLen = next.feed.length;
      const beforePending = next.pendingRoll;
      const beforeTurn = next.turnCount;
      const subState = dispatchGameAction(
        { ...next, previousState: null },
        mapped,
        ruleset,
        pack,
      );
      if (
        subState.feed.length === beforeFeedLen &&
        subState.pendingRoll === beforePending &&
        subState.turnCount === beforeTurn
      ) {
        warnings.push(`Skipped unavailable op "${op.op}"`);
      } else {
        next = stripPrevious(subState);
      }
    }

    const extraRes = applyValidatedEnvelopeExtras(
      next,
      {
        ...action.envelope,
        engine_ops: sanitizedOps,
        warnings: [...action.envelope.warnings, ...warnings],
      },
      ruleset,
      pack,
      {
        usagePill: action.usagePill,
        inspectorId: action.inspectorId,
        turnCountForCodex: state.turnCount,
      },
    );
    next = extraRes.state;

    // Update Story Director pacing counters & consume one-shot pendingNudge
    const curDir = next.storyDirector ?? DEFAULT_STORY_DIRECTOR;
    const isActionTurn = action.envelope.turn_cost === 'action';
    next = {
      ...next,
      storyDirector: {
        ...curDir,
        turnsSinceArcBeat: hadAdvanceArc
          ? 0
          : isActionTurn
            ? curDir.turnsSinceArcBeat + 1
            : curDir.turnsSinceArcBeat,
        turnsSinceEncounter: hadStartEncounter
          ? 0
          : isActionTurn
            ? curDir.turnsSinceEncounter + 1
            : curDir.turnsSinceEncounter,
        tensionPhase: hadStartEncounter
          ? 'climax'
          : curDir.tensionPhase,
        pendingNudge: null,
      },
    };

    if (action.usage) {
      const prevU = next.campaignUsage ?? EMPTY_USAGE_TOTALS;
      next = {
        ...next,
        campaignUsage: {
          calls: prevU.calls + 1,
          freshInputTokens: prevU.freshInputTokens + action.usage.freshInputTokens,
          cachedReadTokens: prevU.cachedReadTokens + action.usage.cachedReadTokens,
          cacheWriteTokens: prevU.cacheWriteTokens + action.usage.cacheWriteTokens,
          outputTokens: prevU.outputTokens + action.usage.outputTokens,
          reasoningTokens: prevU.reasoningTokens + action.usage.reasoningTokens,
          totalTokens: prevU.totalTokens + action.usage.totalTokens,
          costUsd: Number((prevU.costUsd + action.usage.costUsd).toFixed(6)),
          cacheDiscountUsd: Number((prevU.cacheDiscountUsd + action.usage.cacheDiscountUsd).toFixed(6)),
        },
      };
    }

    return withSnapshot(state, next, action.envelope.turn_cost === 'action');
  }

  const base = stripPrevious(state);

  // If a roll card is open, only allow resolving/cancelling it (plus settings/undo above)
  if (base.pendingRoll && action.type !== 'RESOLVE_PENDING_ROLL' && action.type !== 'CANCEL_PENDING_ROLL') {
    return state;
  }

  switch (action.type) {
    case 'SEND_FREEFORM_MESSAGE': {
      const cleaned = action.text.trim();
      if (!cleaned) return state;
      const player = base.partyIds.map((id) => base.entities[id]).find((e) => e?.isPlayer);
      if (!player) return state;
      const node = findWorldNode(pack, base, base.currentNodeId);
      const ambient = node?.ambientNpcs.find((a) => a.id === action.targetId);
      const targetEntity = base.entities[action.targetId];
      const targetLabel =
        action.targetId === 'all'
          ? 'All'
          : action.targetId === 'party'
            ? 'Party'
            : targetEntity
              ? `@${targetEntity.name}`
              : ambient
                ? `@${ambient.name.split(' ').at(-1) ?? ambient.name}`
                : 'All';
      const pRef = base.portraitOverrides?.[player.id];
      const next = appendFeed(base, 'speech', cleaned, {
        speaker: {
          id: player.id,
          name: player.name,
          role: player.role,
          monogram: player.monogram,
          accentColor: player.accentColor,
          portraitId: pRef?.portraitId ?? player.portraitId,
          portraitFit: pRef?.fit ?? player.portraitFit,
        },
        targetLabel,
        pills: [targetLabel],
      });
      return withSnapshot(state, next, false);
    }

    case 'CANCEL_PENDING_ROLL': {
      return { ...base, pendingRoll: null, previousState: state.previousState };
    }

    case 'RESOLVE_PENDING_ROLL': {
      const pending = base.pendingRoll;
      if (!pending) return state;
      const extras = pending.optionalModifiers
        .filter((m) => action.enabledModifierIds.includes(m.id))
        .map((m) => m.expression);
      const next = executePendingRollPurpose(
        base,
        pending,
        action.advantageMode,
        extras,
        ruleset,
        pack,
      );
      return withSnapshot(state, next, true);
    }

    case 'TRAVEL': {
      if (base.combat?.active) {
        return withSnapshot(state, appendFeed(base, 'warning', 'Cannot travel during combat! Flee or defeat enemies first.'), false);
      }
      const currentNode = findWorldNode(pack, base, base.currentNodeId);
      const normTarget = action.toNodeId.trim().toLowerCase();
      const exit = currentNode?.exits.find(
        (e) =>
          e.toNodeId === action.toNodeId ||
          e.label.replace(/\s*\(Uncharted\)\s*$/i, '').trim().toLowerCase() === normTarget,
      );
      const resolvedNodeId = exit?.toNodeId ?? action.toNodeId;
      if (resolvedNodeId === base.currentNodeId) return state;
      const isFastTravel = !exit && Boolean(action.allowFastTravel && base.visitedNodeIds.includes(resolvedNodeId));
      if (!exit && !isFastTravel) return state;
      if (exit?.uncharted) {
        return withSnapshot(
          state,
          appendFeed(
            base,
            'warning',
            `${exit.label}: ${exit.rumorHook ?? 'An uncharted path waits beyond the known map. Expand it to reveal a persistent new location.'}`,
            { pills: ['Uncharted Hook'] },
          ),
          false,
        );
      }
      const targetNode = findWorldNode(pack, base, resolvedNodeId);
      if (!targetNode) return state;

      const travelMinutes = exit?.travelMinutes ?? 15;
      let next = base;
      const clockRes = advanceClockMinutes(next, travelMinutes, ruleset, pack);
      next = clockRes.state;
      const visited = next.visitedNodeIds.includes(targetNode.id)
        ? next.visitedNodeIds
        : [...next.visitedNodeIds, targetNode.id];

      const hook = applyQuestEventHook(next.bounties, 'onNodeEntered', targetNode.id, 1);
      next = {
        ...next,
        currentNodeId: targetNode.id,
        visitedNodeIds: visited,
        bounties: hook.bounties,
      };
      next = appendFeed(
        next,
        'narration',
        `${isFastTravel ? 'Returned' : 'Traveled'} to ${targetNode.name} (${travelMinutes}m). ${targetNode.description}`,
        { pills: [targetNode.safeZone ? 'Safe Zone' : 'Danger Zone'] },
      );
      for (const m of clockRes.messages) next = appendFeed(next, 'system', m, { pills: ['Clock Reset'] });
      for (const qm of hook.updates) next = appendFeed(next, 'quest', qm, { pills: ['Quest Updated'] });
      return withSnapshot(state, next, true);
    }

    case 'TALK_AMBIENT': {
      const node = findWorldNode(pack, base, base.currentNodeId);
      const lowNpc = action.npcId.trim().toLowerCase();
      const npc = node?.ambientNpcs.find(
        (a) => a.id === action.npcId || a.name.trim().toLowerCase() === lowNpc,
      );
      if (!npc) return state;
      let next = base;
      if (npc.dialogueFlag && !next.dialogueFlags.includes(npc.dialogueFlag)) {
        next = { ...next, dialogueFlags: [...next.dialogueFlags, npc.dialogueFlag] };
        const hook = applyQuestEventHook(next.bounties, 'onDialogueFlag', npc.dialogueFlag, 1);
        next = { ...next, bounties: hook.bounties };
        for (const qm of hook.updates) next = appendFeed(next, 'quest', qm, { pills: ['Quest Updated'] });
      }
      const npcPortrait = next.portraitOverrides?.[npc.id];
      next = appendFeed(next, 'speech', npc.dialogueLine ?? npc.blurb, {
        speaker: {
          id: npc.id,
          name: npc.name,
          role: 'NPC',
          monogram: npc.name.slice(0, 1).toUpperCase(),
          accentColor: '#94a3b8',
          portraitId: npcPortrait?.portraitId,
          portraitFit: npcPortrait?.fit,
        },
      });
      return withSnapshot(state, next, true);
    }

    case 'REST_INN': {
      if (base.combat?.active) return state;
      const node = findWorldNode(pack, base, base.currentNodeId);
      const cost = node?.innCost ?? 0;
      const canRestHere = Boolean(node?.safeZone && (node.innCost !== undefined || node.nodeType === 'town'));
      if (!canRestHere) {
        return withSnapshot(state, appendFeed(base, 'warning', 'No resting place here — return to a safe haven to recover.'), false);
      }
      const currShort = ruleset.currencies[0]?.shortLabel ?? 'g';
      const gold = base.currencies.gold ?? 0;
      if (gold < cost) {
        return withSnapshot(state, appendFeed(base, 'warning', `Need ${cost}${currShort} to rest here (have ${gold}${currShort}).`), false);
      }
      const entities = { ...base.entities };
      for (const id of base.partyIds) {
        const ent = entities[id];
        if (!ent) continue;
        entities[id] = recalculateEntityDerived(
          {
            ...ent,
            downed: false,
            dead: false,
            deathSaves: { successes: 0, failures: 0 },
            statuses: [],
            cooldowns: {},
          },
          ruleset,
          pack,
          { fillPools: true },
        );
      }
      let next: GameStateSnapshot = {
        ...base,
        currencies: { ...base.currencies, gold: gold - cost },
        entities,
      };
      const clockRes = advanceClockMinutes(next, 480, ruleset, pack);
      next = clockRes.state;
      const costNote = cost > 0 ? ` (-${cost}${currShort})` : '';
      next = appendFeed(next, 'system', `Rested 8 hours at ${node?.name ?? 'safe haven'}${costNote}. Party fully restored!`, {
        pills: [...(cost > 0 ? [`-${cost}${currShort}`] : []), 'Full HP/MP'],
      });
      for (const m of clockRes.messages) next = appendFeed(next, 'system', m, { pills: ['Clock Reset'] });
      return withSnapshot(state, next, true);
    }

    case 'WAIT_MINUTES': {
      if (base.combat?.active) return state;
      const safeMinutes = Math.max(0, Math.floor(action.minutes));
      if (safeMinutes === 0) return state;
      const clockRes = advanceClockMinutes(base, safeMinutes, ruleset, pack);
      let next = appendFeed(clockRes.state, 'system', `Passed ${safeMinutes} minutes.`, {
        pills: [`+${safeMinutes}m`],
      });
      for (const m of clockRes.messages) next = appendFeed(next, 'system', m, { pills: ['Clock Reset'] });
      return withSnapshot(state, next, true);
    }

    case 'START_ENCOUNTER': {
      if (base.combat?.active || (base.gameMode ?? 'rpg') !== 'rpg') return state;
      const next = startEncounter(base, ruleset, pack, action.mobIds, {
        encounterLabel: action.encounterLabel,
        stakes: action.stakes,
        enemies: action.enemies,
      });
      return withSnapshot(state, next, true);
    }

    case 'ADD_ENEMIES': {
      if (!base.combat?.active) return state;
      const next = addEnemiesToEncounter(base, action.enemies, ruleset, pack, action.reason);
      return withSnapshot(state, next, false);
    }

    case 'END_COMBAT': {
      if (!base.combat?.active) return state;
      const next = endCombatEarly(base, action.outcome, action.summary, pack);
      return withSnapshot(state, next, true);
    }

    case 'GATHER': {
      if (base.combat?.active) return state;
      const node = findWorldNode(pack, base, base.currentNodeId);
      if (!node?.gatherTableId) return state;
      const readyDay = base.nodeGatherReadyDay[node.id] ?? 1;
      if (base.clock.day < readyDay) {
        return withSnapshot(
          state,
          appendFeed(base, 'system', `Herbs in ${node.name} were already picked today (regrow Day ${readyDay}).`),
          false,
        );
      }
      const player = base.partyIds.map((id) => base.entities[id]).find((e) => e?.isPlayer);
      if (!player) return state;
      const wisMod = Math.floor(((player.baseAttributes.wis ?? 10) - 8) / 2);
      const next = requestPlayerRollOrExecute(
        base,
        {
          actor: player,
          actorId: player.id,
          actorName: player.name,
          label: `Forage Herbs (${node.name})`,
          formula: formatD20Formula(wisMod),
          dc: 10,
          advantageMode: 'normal',
          purpose: { kind: 'gather', nodeId: node.id },
        },
        ruleset,
        pack,
      );
      return withSnapshot(state, next, true);
    }

    case 'OPEN_CHEST': {
      if (base.combat?.active) return state;
      const node = findWorldNode(pack, base, base.currentNodeId);
      if (!node?.chestLootTableId) return state;
      if (base.nodeChestLooted[node.id]) {
        return withSnapshot(state, appendFeed(base, 'system', 'The cavern supply chest is already empty.'), false);
      }
      const table = pack.lootTables.find((t) => t.id === node.chestLootTableId);
      if (!table) return state;
      const loot = rollLootTable(base.rngSeed, table);
      let nextInv = base.inventory;
      let nextBounties = base.bounties;
      const pills: string[] = [];
      const qMsgs: string[] = [];
      const currShort = ruleset.currencies[0]?.shortLabel ?? 'g';
      if (loot.gold > 0) pills.push(`+${loot.gold}${currShort}`);
      for (const entry of loot.items) {
        nextInv = addItemToInventory(nextInv, entry.itemId, entry.qty, pack);
        pills.push(`+${entry.qty} ${getItemDef(pack, entry.itemId)?.name ?? entry.itemId}`);
        const hook = applyQuestEventHook(nextBounties, 'onItemLooted', entry.itemId, entry.qty);
        nextBounties = hook.bounties;
        qMsgs.push(...hook.updates);
      }
      let next: GameStateSnapshot = {
        ...base,
        rngSeed: loot.seed,
        currencies: { ...base.currencies, gold: (base.currencies.gold ?? 0) + loot.gold },
        inventory: nextInv,
        bounties: nextBounties,
        nodeChestLooted: { ...base.nodeChestLooted, [node.id]: true },
      };
      next = appendFeed(next, 'loot', `Opened ${table.label}!`, { pills });
      for (const qm of qMsgs) next = appendFeed(next, 'quest', qm, { pills: ['Quest Updated'] });
      return withSnapshot(state, next, true);
    }

    case 'COMBAT_ATTACK': {
      if (!base.combat?.active || !isPlayerTurn(base)) return state;
      const actor = base.partyIds.map((id) => base.entities[id]).find((e) => e?.isPlayer);
      const target = getCombatant(base, action.targetId);
      if (!actor || !target || target.dead) return state;

      const actorSlot = base.combat.turnOrder.find((s) => s.entityId === actor.id);
      const targetSlot = base.combat.turnOrder.find((s) => s.entityId === target.id);
      const weaponRange = getWeaponRange(actor, pack);
      if (!canReachBand(weaponRange, actorSlot?.band ?? 'Melee', targetSlot?.band ?? 'Melee')) {
        return withSnapshot(
          state,
          appendFeed(base, 'warning', `${target.name} is out of ${weaponRange} range — tap Advance first or use a ranged skill.`),
          false,
        );
      }

      const next = requestPlayerRollOrExecute(
        base,
        {
          actor,
          actorId: actor.id,
          actorName: actor.name,
          label: `Attack → ${target.name}`,
          formula: formatD20Formula(actor.derived.hit_bonus ?? 0),
          dc: target.derived.evasion ?? 10,
          advantageMode: 'normal',
          purpose: { kind: 'player_attack', actorId: actor.id, targetId: target.id, weaponRange },
        },
        ruleset,
        pack,
      );
      return withSnapshot(state, next, true);
    }

    case 'COMBAT_SKILL': {
      if (!base.combat?.active || !isPlayerTurn(base)) return state;
      const actor = base.partyIds.map((id) => base.entities[id]).find((e) => e?.isPlayer);
      const skill = getSkillDef(pack, action.skillId, base.combat, actor);
      if (!actor || !skill) return state;
      if (skill.mpCost > 0 && isEntitySilenced(actor, ruleset)) {
        return withSnapshot(state, appendFeed(base, 'warning', `${actor.name} is Silenced and cannot cast ${skill.name}!`), false);
      }
      if ((actor.cooldowns[skill.id] ?? 0) > 0) {
        return withSnapshot(state, appendFeed(base, 'warning', `${skill.name} is on cooldown (${actor.cooldowns[skill.id]}t).`), false);
      }
      if (actor.pools.mp < skill.mpCost) {
        return withSnapshot(state, appendFeed(base, 'warning', `Need ${skill.mpCost} MP for ${skill.name}.`), false);
      }

      if (skill.targetType === 'single_ally') {
        const allyTarget = getCombatant(base, action.targetId);
        if (!allyTarget || allyTarget.dead || Boolean(allyTarget.isEnemy) !== Boolean(actor.isEnemy)) {
          return withSnapshot(state, appendFeed(base, 'warning', `${skill.name} can only target an ally!`), false);
        }
      }

      if (skill.targetType === 'single_enemy') {
        const target = getCombatant(base, action.targetId);
        if (!target || target.dead) return state;
        const actorSlot = base.combat.turnOrder.find((s) => s.entityId === actor.id);
        const targetSlot = base.combat.turnOrder.find((s) => s.entityId === target.id);
        if (!canReachBand(skill.range, actorSlot?.band ?? 'Melee', targetSlot?.band ?? 'Melee')) {
          return withSnapshot(
            state,
            appendFeed(base, 'warning', `${target.name} is out of ${skill.range} range — tap Advance first!`),
            false,
          );
        }
      }

      if (skill.autoHit || skill.targetType === 'self' || skill.targetType === 'single_ally' || skill.targetType === 'all_allies') {
        let next = resolveSkillWithRoll(base, actor.id, skill.id, action.targetId, 'normal', [], ruleset, pack);
        next = processCurrentAndSubsequentTurns(next, ruleset, pack);
        return withSnapshot(state, next, true);
      }

      const target = getCombatant(base, action.targetId);
      const hitBonus = (actor.derived.hit_bonus ?? 0) + (skill.attackBonus ?? 0);
      const next = requestPlayerRollOrExecute(
        base,
        {
          actor,
          actorId: actor.id,
          actorName: actor.name,
          label: `${skill.name} → ${target?.name ?? 'Enemies'}`,
          formula: formatD20Formula(hitBonus),
          dc: target?.derived.evasion ?? 10,
          advantageMode: 'normal',
          purpose: { kind: 'player_skill', actorId: actor.id, skillId: skill.id, targetId: action.targetId },
        },
        ruleset,
        pack,
      );
      return withSnapshot(state, next, true);
    }

    case 'COMBAT_GUARD': {
      if (!base.combat?.active || !isPlayerTurn(base)) return state;
      const actor = base.partyIds.map((id) => base.entities[id]).find((e) => e?.isPlayer);
      if (!actor) return state;
      let next = applyGuardAction(base, actor.id, ruleset, pack);
      next = processCurrentAndSubsequentTurns(next, ruleset, pack);
      return withSnapshot(state, next, true);
    }

    case 'COMBAT_MOVE': {
      if (!base.combat?.active || !isPlayerTurn(base)) return state;
      const actor = base.partyIds.map((id) => base.entities[id]).find((e) => e?.isPlayer);
      if (!actor) return state;
      const slot = base.combat.turnOrder.find((s) => s.entityId === actor.id);
      if (slot?.movedThisTurn) {
        return withSnapshot(
          state,
          appendFeed(base, 'warning', 'Already moved this turn — choose an action!'),
          false,
        );
      }
      const next = moveCombatantBand(base, actor.id, action.direction);
      // Free 1-per-turn step: does NOT end the player's turn!
      return withSnapshot(state, next, false);
    }

    case 'COMBAT_FLEE': {
      if (!base.combat?.active || !isPlayerTurn(base)) return state;
      const actor = base.partyIds.map((id) => base.entities[id]).find((e) => e?.isPlayer);
      if (!actor) return state;
      const dc = 10 + Math.min(4, Object.values(base.combat.enemies).filter((e) => !e.dead).length);
      const dexMod = Math.floor(((actor.baseAttributes.dex ?? 10) - 8) / 2);
      const next = requestPlayerRollOrExecute(
        base,
        {
          actor,
          actorId: actor.id,
          actorName: actor.name,
          label: `Flee Combat`,
          formula: formatD20Formula(dexMod),
          dc,
          advantageMode: 'normal',
          purpose: { kind: 'flee', actorId: actor.id },
        },
        ruleset,
        pack,
      );
      return withSnapshot(state, next, true);
    }

    case 'USE_ITEM': {
      const user = base.partyIds.map((id) => base.entities[id]).find((e) => e?.isPlayer);
      if (!user) return state;
      if (base.combat?.active && !isPlayerTurn(base)) return state;
      let next = useConsumableItem(base, user.id, action.targetId, action.itemId, ruleset, pack);
      const consumed = next.inventory !== base.inventory || next.combat?.active !== base.combat?.active;
      if (!consumed) {
        return withSnapshot(state, next, false);
      }
      if (next.combat?.active) {
        next = processCurrentAndSubsequentTurns(next, ruleset, pack);
      }
      return withSnapshot(state, next, true);
    }

    case 'USE_SKILL_OOC': {
      if (base.combat?.active) return state;
      const actor = base.entities[action.actorId];
      const target = base.entities[action.targetId];
      if (!actor || !base.partyIds.includes(actor.id) || actor.dead || actor.downed) return state;
      if (!target || !base.partyIds.includes(target.id) || target.dead) return state;
      const skill = getSkillDef(pack, action.skillId, null, actor);
      if (!skill?.canUseOutOfCombat) return state;
      const prevMp = actor.pools.mp;
      const prevFeedLen = base.feed.length;
      const next = resolveSkillWithRoll(base, action.actorId, action.skillId, action.targetId, 'normal', [], ruleset, pack);
      const didCast = next.entities[actor.id]?.pools.mp !== prevMp || next.feed.length > prevFeedLen && next.feed[next.feed.length - 1]?.kind !== 'warning';
      return withSnapshot(state, next, didCast);
    }

    case 'EQUIP_ITEM': {
      if (base.combat?.active) {
        return withSnapshot(state, appendFeed(base, 'warning', 'Cannot change equipment during active combat.'), false);
      }
      const entity = base.entities[action.entityId];
      if (!entity) return state;
      const res = equipItemOnEntity(entity, base.inventory, action.itemId, ruleset, pack);
      if (!res.ok) return withSnapshot(state, appendFeed(base, 'warning', res.message), false);
      const next: GameStateSnapshot = {
        ...base,
        entities: { ...base.entities, [entity.id]: res.entity },
        inventory: res.inventory,
      };
      return withSnapshot(state, appendFeed(next, 'system', res.message, { pills: ['Equipped'] }), true);
    }

    case 'UNEQUIP_SLOT': {
      if (base.combat?.active) {
        return withSnapshot(state, appendFeed(base, 'warning', 'Cannot change equipment during active combat.'), false);
      }
      const entity = base.entities[action.entityId];
      if (!entity) return state;
      const res = unequipSlotOnEntity(entity, base.inventory, action.slot, ruleset, pack);
      if (!res.ok) return withSnapshot(state, appendFeed(base, 'warning', res.message), false);
      const next: GameStateSnapshot = {
        ...base,
        entities: { ...base.entities, [entity.id]: res.entity },
        inventory: res.inventory,
      };
      return withSnapshot(state, appendFeed(next, 'system', res.message), true);
    }

    case 'BUY_ITEM': {
      if (base.combat?.active) {
        return withSnapshot(state, appendFeed(base, 'warning', 'Cannot shop during active combat.'), false);
      }
      const stock = base.shopStock[base.currentNodeId];
      if (!stock) return state;
      const res = buyShopItem(stock, base.inventory, base.currencies.gold ?? 0, action.itemId, ruleset, pack);
      if (!res.ok) return withSnapshot(state, appendFeed(base, 'warning', res.message), false);
      const hook = applyQuestEventHook(base.bounties, 'onItemLooted', action.itemId, 1);
      let next: GameStateSnapshot = {
        ...base,
        shopStock: { ...base.shopStock, [base.currentNodeId]: res.stock },
        inventory: res.inventory,
        currencies: { ...base.currencies, gold: res.gold },
        bounties: hook.bounties,
      };
      next = appendFeed(next, 'system', res.message, { pills: ['Shop'] });
      for (const qm of hook.updates) next = appendFeed(next, 'quest', qm, { pills: ['Quest Updated'] });
      return withSnapshot(state, next, true);
    }

    case 'SELL_ITEM': {
      if (base.combat?.active) {
        return withSnapshot(state, appendFeed(base, 'warning', 'Cannot shop during active combat.'), false);
      }
      const node = findWorldNode(pack, base, base.currentNodeId);
      if (!node?.hasShop) return state;
      const res = sellInventoryItem(base.inventory, base.currencies.gold ?? 0, action.itemId, ruleset, pack);
      if (!res.ok) return withSnapshot(state, appendFeed(base, 'warning', res.message), false);
      const next: GameStateSnapshot = {
        ...base,
        inventory: res.inventory,
        currencies: { ...base.currencies, gold: res.gold },
      };
      return withSnapshot(state, appendFeed(next, 'system', res.message, { pills: ['Sold'] }), true);
    }

    case 'CRAFT_RECIPE': {
      if (base.combat?.active) {
        return withSnapshot(state, appendFeed(base, 'warning', 'Cannot craft during active combat.'), false);
      }
      const recipe = pack.craftingRecipes.find((r) => r.id === action.recipeId);
      if (!recipe) return state;
      const res = craftRecipe(recipe, base.inventory, base.currencies.gold ?? 0, pack);
      if (!res.ok) return withSnapshot(state, appendFeed(base, 'warning', res.message), false);
      const hook = res.outputItemId
        ? applyQuestEventHook(base.bounties, 'onItemLooted', res.outputItemId, res.outputQty ?? 1)
        : { bounties: base.bounties, updates: [] };
      let next: GameStateSnapshot = {
        ...base,
        inventory: res.inventory,
        currencies: { ...base.currencies, gold: res.gold },
        bounties: hook.bounties,
      };
      next = appendFeed(next, 'loot', res.message, { pills: ['Crafted'] });
      for (const qm of hook.updates) next = appendFeed(next, 'quest', qm, { pills: ['Quest Updated'] });
      return withSnapshot(state, next, true);
    }

    case 'ACCEPT_BOUNTY': {
      const res = acceptBounty(base.bounties, action.questId);
      if (!res.accepted) return state;
      let next: GameStateSnapshot = { ...base, bounties: res.bounties };
      next = appendFeed(next, 'quest', `Accepted contract: ${res.accepted.title} (${res.accepted.description}).`, {
        pills: ['Quest Accepted'],
      });
      if (
        res.accepted.objectiveType === 'onDialogueFlag' &&
        next.dialogueFlags.includes(res.accepted.targetId)
      ) {
        const hook = applyQuestEventHook(next.bounties, 'onDialogueFlag', res.accepted.targetId, 1);
        next = { ...next, bounties: hook.bounties };
        for (const qm of hook.updates) next = appendFeed(next, 'quest', qm, { pills: ['Quest Updated'] });
      }
      return withSnapshot(state, next, true);
    }

    case 'TURN_IN_BOUNTY': {
      if (base.combat?.active) {
        return withSnapshot(state, appendFeed(base, 'warning', 'Finish combat before turning in contracts.'), false);
      }
      const node = findWorldNode(pack, base, base.currentNodeId);
      const quest = base.bounties.find((q) => q.id === action.questId);
      if (!quest || quest.status !== 'completed') return state;
      const canTurnInHere =
        quest.turnInMode === 'anywhere' ||
        (quest.turnInMode === 'giver_node' && quest.giverNodeId === base.currentNodeId) ||
        (!quest.giverNodeId && Boolean(node?.hasBountyBoard));
      if (!canTurnInHere) {
        const msg =
          quest.turnInMode === 'giver_node' && quest.giverName
            ? `Return to ${quest.giverName} to turn in "${quest.title}".`
            : 'Return to a bounty board to turn in contracts.';
        return withSnapshot(state, appendFeed(base, 'warning', msg), false);
      }

      const nextBounties = base.bounties.map((q) =>
        q.id === quest.id ? { ...q, status: 'turned_in' as const } : q,
      );
      let nextInv = base.inventory;
      const currShort = ruleset.currencies[0]?.shortLabel ?? 'g';
      const pills = [`+${quest.rewardGold}${currShort}`, `+${quest.rewardXp} XP`];
      if (quest.rewardItemId) {
        const qty = quest.rewardItemQty ?? 1;
        nextInv = addItemToInventory(nextInv, quest.rewardItemId, qty, pack);
        pills.push(`+${qty} ${getItemDef(pack, quest.rewardItemId)?.name ?? quest.rewardItemId}`);
      }

      const nextEntities = { ...base.entities };
      const lvlMsgs: string[] = [];
      for (const id of base.partyIds) {
        const ent = nextEntities[id];
        if (!ent || ent.dead) continue;
        const g = grantXp(ent, quest.rewardXp, ruleset, pack);
        const progressed =
          g.leveledUp && !g.entity.isPlayer && (g.entity.buildMode ?? 'auto') === 'auto'
            ? autoInvestSkillPoints(g.entity, ruleset, pack)
            : g.entity;
        nextEntities[id] = progressed;
        if (g.leveledUp) lvlMsgs.push(`${progressed.name} reached Lv ${progressed.level}!`);
      }

      let next: GameStateSnapshot = {
        ...base,
        currencies: { ...base.currencies, gold: (base.currencies.gold ?? 0) + quest.rewardGold },
        inventory: nextInv,
        entities: nextEntities,
        bounties: nextBounties,
      };
      next = appendFeed(next, 'quest', `Completed contract: ${quest.title}!`, { pills });
      for (const m of lvlMsgs) next = appendFeed(next, 'system', `⬆ ${m}`, { pills: ['Level Up'] });
      return withSnapshot(state, next, true);
    }

    case 'TOGGLE_GAMBIT': {
      const entity = base.entities[action.entityId];
      if (!entity) return state;
      const gambits = entity.gambits.map((g) =>
        g.id === action.gambitId ? { ...g, enabled: !g.enabled } : g,
      );
      return withSnapshot(state, { ...base, entities: { ...base.entities, [entity.id]: { ...entity, gambits } } }, false);
    }

    case 'MOVE_GAMBIT': {
      const entity = base.entities[action.entityId];
      if (!entity) return state;
      const idx = entity.gambits.findIndex((g) => g.id === action.gambitId);
      if (idx === -1) return state;
      const swapIdx = action.direction === 'up' ? idx - 1 : idx + 1;
      if (swapIdx < 0 || swapIdx >= entity.gambits.length) return state;
      const nextGambits = [...entity.gambits];
      [nextGambits[idx], nextGambits[swapIdx]] = [nextGambits[swapIdx], nextGambits[idx]];
      return withSnapshot(
        state,
        { ...base, entities: { ...base.entities, [entity.id]: { ...entity, gambits: nextGambits } } },
        false,
      );
    }

    case 'TOGGLE_COMPANION': {
      if (base.combat?.active) {
        return withSnapshot(state, appendFeed(base, 'warning', 'Cannot swap party members during combat.'), false);
      }
      const ent = base.entities[action.entityId];
      if (!ent || ent.isPlayer) return state;
      const inParty = base.partyIds.includes(ent.id);
      const nextParty = inParty
        ? base.partyIds.filter((id) => id !== ent.id)
        : [...base.partyIds, ent.id];
      const nextBench = inParty
        ? [...base.benchedCompanionIds, ent.id]
        : base.benchedCompanionIds.filter((id) => id !== ent.id);
      const next = appendFeed(
        { ...base, partyIds: nextParty, benchedCompanionIds: nextBench },
        'system',
        inParty ? `${ent.name} stepped back to the Guild Hall bench.` : `${ent.name} (${ent.role}) joined the active party.`,
      );
      return withSnapshot(state, next, true);
    }

    case 'RESET_DEFEAT_TO_TOWN': {
      const entities = { ...base.entities };
      for (const id of base.partyIds) {
        const ent = entities[id];
        if (!ent) continue;
        entities[id] = recalculateEntityDerived(
          { ...ent, downed: false, dead: false, deathSaves: { successes: 0, failures: 0 }, statuses: [], cooldowns: {} },
          ruleset,
          pack,
          { fillPools: false },
        );
        entities[id] = {
          ...entities[id],
          pools: {
            hp: Math.max(1, Math.round((entities[id].derived.max_hp ?? 1) * 0.5)),
            mp: Math.max(0, Math.round((entities[id].derived.max_mp ?? 0) * 0.5)),
          },
        };
      }
      const recoveryNodeId = base.startNodeId ?? pack.startNodeId;
      const recoveryNode = findWorldNode(pack, base, recoveryNodeId);
      const currShort = ruleset.currencies[0]?.shortLabel ?? 'g';
      const lostGold = Math.min(base.currencies.gold ?? 0, 10);
      const next = appendFeed(
        {
          ...base,
          currentNodeId: recoveryNodeId,
          combat: null,
          pendingRoll: null,
          entities,
          currencies: { ...base.currencies, gold: (base.currencies.gold ?? 0) - lostGold },
        },
        'system',
        `Your party recovered back at ${recoveryNode?.name ?? 'your starting haven'}${lostGold > 0 ? ` (${lostGold}${currShort} lost)` : ''}.`,
        { pills: ['Recovered'] },
      );
      return withSnapshot(state, next, true);
    }
  }
}
