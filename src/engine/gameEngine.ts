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
  advanceLifeSlot,
  computeCondition,
  createInitialLifeSimState,
  DEFAULT_SOL_CONFIG,
  relaxLifeSlot,
  sleepLifeRollover,
} from './lifeClock';
import { formatPronounLabel, validateAdultAge } from './lifeProfile';
import { canGroupBeIntimate } from './intimacyGate';
import { syncEntityLocationsForSlot } from './lifeSchedules';
import {
  applyPhoneChoice,
  appendPhoneMessage,
  createInitialPhoneState,
  ensurePhoneState,
  markThreadRead,
  runPhoneTriggers,
} from './lifePhone';
import {
  createCustomBondContact,
  promoteAmbientNpcToBonds,
  PromoteAmbientOptions,
} from './lifeCast';
import {
  applyBondDelta,
  advanceReadyTier,
  answerAdvise,
  apologizeToNpc,
  attemptConfess,
  attemptSetQpp,
  createInitialRelationship,
  giveGiftToNpc,
  getTier5KeepsakeAndTitle,
  meetNpc,
  resetDailyRelationships,
  stayPlatonic,
} from './relationships';
import {
  createInitialRentState,
  payRentNow,
  performJobShift,
  performTrainActivity,
  processSundayRentRollover,
} from './jobs';
import {
  claimWeeklyStampReward,
  createInitialStampCard,
  markStamp,
  resolveEventChoice,
  rollStreetEncounter,
} from './lifeEvents';
import { getSolWorldEvents, getSolWorldJobs } from '../data/solTemplates';
import { getSceneProfile } from '../data/sceneProfiles';
import {
  applyDateSceneBeat,
  applyMinigameBonusToDate,
  cancelScheduledDate,
  checkMissedScheduledDates,
  finishDateSession,
  scheduleDate,
  startDateSession,
} from './dates';
import { quickResolveScenePulse } from './scenePulse';
import {
  applyExplicitCommand,
  createActiveExplicitScene,
  endExplicitScene,
} from './explicitCommands';
import type {
  BeatLength,
  ExplicitPacing,
  ExplicitPositionPreset,
  ExplicitTempo,
  LifeProfile,
  LifeStatKey,
  MinigameId,
  SceneProfileId,
  SolThemePref,
  TimeSlot,
} from '../types/lifeSim';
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
      npcSheetSchema?: import('../types/llm').NpcSheetFieldDef[];
      asSwipeAlternative?: boolean;
    }
  | { type: 'EDIT_FEED_ENTRY'; entryId: string; text: string }
  | { type: 'SWIPE_FEED_ENTRY'; entryId: string; direction: 'prev' | 'next' }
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
  | { type: 'NEW_CAMPAIGN'; seed?: number }
  | {
      type: 'SOL_PASS_SLOT';
      mode?: 'relax' | 'advance';
      strenuous?: boolean;
      energyDelta?: number;
      moodDelta?: number;
      reason?: string;
    }
  | { type: 'SOL_SLEEP'; lateNight?: boolean; reason?: string }
  | { type: 'SOL_UPDATE_PROFILE'; entityId: string; patch: Partial<LifeProfile> }
  | { type: 'SOL_SET_THEME_PREF'; themePref: SolThemePref }
  | { type: 'SOL_SET_VIBE_HINTS'; enabled: boolean }
  | { type: 'SOL_GIVE_GIFT'; entityId: string; itemId: string }
  | { type: 'SOL_ANSWER_ADVISE'; entityId: string; choiceId: string }
  | { type: 'SOL_CONFESS'; entityId: string }
  | { type: 'SOL_SET_QPP'; entityId: string }
  | { type: 'SOL_STAY_PLATONIC'; entityId: string }
  | { type: 'SOL_APOLOGIZE'; entityId: string }
  | { type: 'SOL_ADVANCE_READY_TIER'; entityId: string }
  | { type: 'SOL_CHECK_SYNC_AMBIENT'; entityId?: string }
  | { type: 'SOL_USE_SNACK'; itemId: string }
  | { type: 'SOL_OPEN_PHONE' }
  | { type: 'SOL_MARK_THREAD_READ'; entityId: string }
  | { type: 'SOL_REPLY_PHONE_CHOICE'; entityId: string; messageId: string; choiceId: string }
  | { type: 'SOL_WORK_SHIFT'; jobId: string }
  | { type: 'SOL_ENROLL_SHIFT'; jobId: string; enrolled: boolean }
  | { type: 'SOL_TRAIN_ACTIVITY'; statKey: LifeStatKey; label: string; venueNodeId?: string }
  | { type: 'SOL_PAY_RENT'; mode?: 'pay' | 'loan' }
  | { type: 'SOL_CLAIM_STAMP_REWARD' }
  | { type: 'SOL_RESOLVE_EVENT_CHOICE'; eventId: string; choiceId: string }
  | { type: 'SOL_TRIGGER_ENCOUNTER'; eventId?: string }
  | { type: 'SOL_CLEAR_ACTIVE_EVENT' }
  | { type: 'SOL_COMPLETE_ERRAND'; questId: string }
  | {
      type: 'SOL_SCHEDULE_DATE';
      entityId: string;
      venueNodeId: string;
      day: number;
      slot: TimeSlot;
      kind: 'hangout' | 'date';
    }
  | {
      type: 'SOL_START_DATE';
      entityIds: string[];
      venueNodeId?: string;
      profileId?: SceneProfileId;
    }
  | { type: 'SOL_SCENE_BEAT'; actionId?: string; freeformText?: string; quickResolve?: boolean }
  | { type: 'SOL_FINISH_DATE' }
  | { type: 'SOL_CANCEL_DATE'; dateId: string }
  | { type: 'SOL_APPLY_MINIGAME_RESULT'; game: MinigameId; score: number }
  | { type: 'SOL_TOGGLE_SCENE_PULSE'; visible: boolean }
  | { type: 'SOL_SET_ACTIVE_TITLE'; title: string }
  | { type: 'SOL_EQUIP_OUTFIT'; outfitStyle: string }
  | { type: 'SOL_SET_MEMORY_CG'; memoryId: string; assetId: string }
  | { type: 'SOL_PROMOTE_AMBIENT_NPC'; ambientId: string; options: PromoteAmbientOptions }
  | { type: 'SOL_ADD_CUSTOM_CONTACT'; name: string; trope: string; age: number | string; pronouns?: string; homeNodeId?: string }
  | { type: 'SOL_ARCHIVE_NPC'; entityId: string; archived: boolean }
  | { type: 'SOL_APPEND_PHONE_AI_REPLY'; entityId: string; playerText: string; npcReply: string }
  | {
      type: 'SOL_BEGIN_EXPLICIT_SCENE';
      partnerIds: string[];
      tempo?: ExplicitTempo;
      position?: ExplicitPositionPreset;
      customPosition?: string;
    }
  | {
      type: 'SOL_EXPLICIT_COMMAND';
      commandId: string;
      tempo?: ExplicitTempo;
      note?: string;
      targetId?: 'all' | string;
      position?: ExplicitPositionPreset;
      customPosition?: string;
    }
  | { type: 'SOL_SET_EXPLICIT_TEMPO'; tempo: ExplicitTempo }
  | { type: 'SOL_SET_EXPLICIT_TARGET'; targetId: 'all' | string }
  | { type: 'SOL_SET_EXPLICIT_POSITION'; position: ExplicitPositionPreset; customPosition?: string }
  | { type: 'SOL_SET_EXPLICIT_PREFS'; beatLength?: BeatLength; pacing?: ExplicitPacing }
  | { type: 'SOL_END_EXPLICIT_SCENE' }
  | {
      type: 'SOL_UPDATE_SEX_PROFILE';
      entityId: string;
      patch: Partial<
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
    };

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
    lifeSim:
      (snap.gameMode ?? 'rpg') === 'slice_of_life'
        ? snap.lifeSim
          ? {
              ...snap.lifeSim,
              config: {
                ...DEFAULT_SOL_CONFIG,
                ...(snap.lifeSim.config ?? {}),
              },
              phone: snap.lifeSim.phone ?? createInitialPhoneState(),
              scheduledDates: Array.isArray(snap.lifeSim.scheduledDates)
                ? snap.lifeSim.scheduledDates
                : [],
              jobProgress:
                snap.lifeSim.jobProgress && typeof snap.lifeSim.jobProgress === 'object'
                  ? snap.lifeSim.jobProgress
                  : {},
              rent: snap.lifeSim.rent ?? createInitialRentState(),
              stampCard: snap.lifeSim.stampCard ?? createInitialStampCard(),
              completedEventIds: Array.isArray(snap.lifeSim.completedEventIds)
                ? snap.lifeSim.completedEventIds
                : [],
              eventChoiceHistory:
                snap.lifeSim.eventChoiceHistory && typeof snap.lifeSim.eventChoiceHistory === 'object'
                  ? snap.lifeSim.eventChoiceHistory
                  : {},
              activeEventId: snap.lifeSim.activeEventId ?? null,
              activeDate: snap.lifeSim.activeDate ?? null,
              activeScene: snap.lifeSim.activeScene ?? null,
              showScenePulse: snap.lifeSim.showScenePulse !== false,
              anniversaryLogs: Array.isArray(snap.lifeSim.anniversaryLogs)
                ? snap.lifeSim.anniversaryLogs
                : [],
              memoryAlbum: Array.isArray(snap.lifeSim.memoryAlbum)
                ? snap.lifeSim.memoryAlbum
                : [],
              keepsakes: Array.isArray(snap.lifeSim.keepsakes)
                ? snap.lifeSim.keepsakes
                : [],
              earnedTitles: Array.isArray(snap.lifeSim.earnedTitles)
                ? snap.lifeSim.earnedTitles
                : [],
              jobs: Array.isArray(snap.lifeSim.jobs) ? snap.lifeSim.jobs : undefined,
              events: Array.isArray(snap.lifeSim.events) ? snap.lifeSim.events : undefined,
              indoorNodeIds: Array.isArray(snap.lifeSim.indoorNodeIds)
                ? snap.lifeSim.indoorNodeIds
                : undefined,
            }
          : createInitialLifeSimState(undefined, typeof snap.rngSeed === 'number' ? snap.rngSeed : 1)
        : snap.lifeSim,
    entities: Object.fromEntries(
      Object.entries(snap.entities ?? {}).map(([id, ent]) => [
        id,
        ent && !ent.isEnemy && (snap.gameMode ?? 'rpg') === 'rpg' && !ent.skillTree
          ? ensureEntitySkillTree(ent)
          : ent,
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
    if (
      (state.gameMode ?? 'rpg') === 'slice_of_life' &&
      action.patch.age !== undefined &&
      action.patch.age !== ''
    ) {
      const ageCheck = validateAdultAge(action.patch.age);
      if (!ageCheck.ok) {
        return withSnapshot(
          state,
          appendFeed(stripPrevious(state), 'warning', ageCheck.error, { pills: ['Age 18+'] }),
          false,
        );
      }
      const normalizedAge = String(ageCheck.age);
      const mergedProfile = { ...(ent.profile ?? {}), ...action.patch, age: normalizedAge };
      const updated: Entity = {
        ...ent,
        profile: mergedProfile,
        age: normalizedAge,
        lifeProfile: ent.lifeProfile ? { ...ent.lifeProfile, age: ageCheck.age } : ent.lifeProfile,
      };
      return {
        ...state,
        entities: { ...state.entities, [ent.id]: updated },
      };
    }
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

  if (action.type === 'SOL_SET_THEME_PREF') {
    if ((state.gameMode ?? 'rpg') !== 'slice_of_life' || !state.lifeSim) return state;
    return {
      ...state,
      lifeSim: {
        ...state.lifeSim,
        config: {
          ...state.lifeSim.config,
          themePref: action.themePref,
        },
      },
    };
  }

  if (action.type === 'SOL_SET_VIBE_HINTS') {
    if ((state.gameMode ?? 'rpg') !== 'slice_of_life' || !state.lifeSim) return state;
    return {
      ...state,
      lifeSim: {
        ...state.lifeSim,
        config: {
          ...state.lifeSim.config,
          showVibeHints: action.enabled,
        },
      },
    };
  }

  if (action.type === 'SOL_CHECK_SYNC_AMBIENT') {
    if ((state.gameMode ?? 'rpg') !== 'slice_of_life' || !state.lifeSim) return state;
    const synced = syncEntityLocationsForSlot(stripPrevious(state));
    const day = synced.lifeSim!.day;
    const nextEntities = { ...synced.entities };
    let changed = false;
    if (action.entityId && nextEntities[action.entityId] && !nextEntities[action.entityId].isPlayer) {
      const updated = meetNpc(nextEntities[action.entityId], day);
      if (updated !== nextEntities[action.entityId]) {
        nextEntities[action.entityId] = updated;
        changed = true;
      }
    } else {
      for (const [id, ent] of Object.entries(nextEntities)) {
        if (!ent.isPlayer && ent.locationNodeId === synced.currentNodeId && !ent.relationship?.met) {
          nextEntities[id] = meetNpc(ent, day);
          changed = true;
        }
      }
    }
    return withSnapshot(
      state,
      changed ? { ...synced, entities: nextEntities } : synced,
      false,
    );
  }

  if (action.type === 'SOL_GIVE_GIFT') {
    if ((state.gameMode ?? 'rpg') !== 'slice_of_life' || !state.lifeSim) return state;
    const base = stripPrevious(state);
    const life = base.lifeSim!;
    const npc = base.entities[action.entityId];
    if (!npc || npc.isPlayer) return state;
    const invIdx = base.inventory.findIndex((e) => e.itemId === action.itemId && e.qty > 0);
    if (invIdx === -1) {
      return withSnapshot(state, appendFeed(base, 'warning', 'That item is not in your tote bag.'), false);
    }
    const item = getItemDef(pack, action.itemId);
    if (!item || item.giftable === false) {
      return withSnapshot(state, appendFeed(base, 'warning', 'That item cannot be gifted.'), false);
    }
    const res = giveGiftToNpc(npc, item, life);
    if (!res.ok) {
      return withSnapshot(state, appendFeed(base, 'warning', res.message), false);
    }
    const nextInv = base.inventory
      .map((entry, idx) => (idx === invIdx ? { ...entry, qty: entry.qty - 1 } : entry))
      .filter((entry) => entry.qty > 0);
    let next: GameStateSnapshot = {
      ...base,
      inventory: nextInv,
      entities: { ...base.entities, [npc.id]: res.entity },
    };
    next = markStamp(next, 'gift_friend');
    const deltaPill = `${res.delta >= 0 ? '+' : ''}${res.delta} Bond`;
    return withSnapshot(
      state,
      appendFeed(next, 'system', res.message, {
        pills: [
          res.reaction.toUpperCase(),
          deltaPill,
          ...(res.birthdayBonus ? ['Birthday ×3'] : []),
          ...(res.fatigueMult < 1 ? [`Repeat ${Math.round(res.fatigueMult * 100)}%`] : []),
        ],
      }),
      true,
    );
  }

  if (action.type === 'SOL_ANSWER_ADVISE') {
    if ((state.gameMode ?? 'rpg') !== 'slice_of_life' || !state.lifeSim) return state;
    const base = stripPrevious(state);
    const life = base.lifeSim!;
    const npc = base.entities[action.entityId];
    if (!npc || npc.isPlayer) return state;
    const res = answerAdvise(npc, action.choiceId, life);
    if (!res.ok) {
      return withSnapshot(state, appendFeed(base, 'warning', res.message), false);
    }
    let next: GameStateSnapshot = {
      ...base,
      entities: { ...base.entities, [npc.id]: res.entity },
    };
    next = markStamp(next, 'advise_talk');
    return withSnapshot(
      state,
      appendFeed(next, 'system', res.message, {
        pills: ['Advise', `+${res.delta} Bond`],
      }),
      true,
    );
  }

  if (action.type === 'SOL_CONFESS') {
    if ((state.gameMode ?? 'rpg') !== 'slice_of_life' || !state.lifeSim) return state;
    const base = stripPrevious(state);
    const life = base.lifeSim!;
    const player = base.partyIds.map((id) => base.entities[id]).find((e) => e?.isPlayer);
    const npc = base.entities[action.entityId];
    if (!player || !npc || npc.isPlayer) return state;
    const res = attemptConfess(player, npc, base.entities, life.config, life.day);
    if (!res.ok) {
      return withSnapshot(state, appendFeed(base, 'warning', res.message), false);
    }
    let next: GameStateSnapshot = {
      ...base,
      entities: { ...base.entities, [npc.id]: res.entity },
    };
    next = markStamp(next, 'advise_talk');
    return withSnapshot(
      state,
      appendFeed(next, res.outcome === 'tension_conflict' ? 'warning' : 'system', res.message, {
        pills: [res.outcome === 'tension_conflict' ? 'Tension' : 'Confession'],
      }),
      true,
    );
  }

  if (action.type === 'SOL_SET_QPP') {
    if ((state.gameMode ?? 'rpg') !== 'slice_of_life' || !state.lifeSim) return state;
    const base = stripPrevious(state);
    const life = base.lifeSim!;
    const player = base.partyIds.map((id) => base.entities[id]).find((e) => e?.isPlayer);
    const npc = base.entities[action.entityId];
    if (!player || !npc || npc.isPlayer) return state;
    const res = attemptSetQpp(player, npc, life.config, life.day);
    if (!res.ok) {
      return withSnapshot(state, appendFeed(base, 'warning', res.message), false);
    }
    return withSnapshot(
      state,
      appendFeed(
        { ...base, entities: { ...base.entities, [npc.id]: res.entity } },
        'system',
        res.message,
        { pills: ['QPP'] },
      ),
      true,
    );
  }

  if (action.type === 'SOL_STAY_PLATONIC') {
    if ((state.gameMode ?? 'rpg') !== 'slice_of_life' || !state.lifeSim) return state;
    const base = stripPrevious(state);
    const life = base.lifeSim!;
    const npc = base.entities[action.entityId];
    if (!npc || npc.isPlayer) return state;
    const res = stayPlatonic(npc, life.day);
    if (!res.ok) {
      return withSnapshot(state, appendFeed(base, 'warning', res.message), false);
    }
    return withSnapshot(
      state,
      appendFeed(
        { ...base, entities: { ...base.entities, [npc.id]: res.entity } },
        'system',
        res.message,
        { pills: ['Platonic'] },
      ),
      true,
    );
  }

  if (action.type === 'SOL_APOLOGIZE') {
    if ((state.gameMode ?? 'rpg') !== 'slice_of_life' || !state.lifeSim) return state;
    const base = stripPrevious(state);
    const life = base.lifeSim!;
    const npc = base.entities[action.entityId];
    if (!npc || npc.isPlayer) return state;
    const res = apologizeToNpc(npc, life);
    if (!res.ok) {
      return withSnapshot(state, appendFeed(base, 'warning', res.message), false);
    }
    let next: GameStateSnapshot = {
      ...base,
      entities: { ...base.entities, [npc.id]: res.entity },
    };
    const slotRes = advanceLifeSlot(next, ruleset, pack, {
      strenuous: false,
      reason: `Talked things through with ${npc.name}.`,
    });
    next = slotRes.slept
      ? syncEntityLocationsForSlot(resetDailyRelationships(slotRes.state))
      : syncEntityLocationsForSlot(slotRes.state);
    if (slotRes.slept) {
      const rentRes = processSundayRentRollover(next, life.day);
      next = rentRes.state;
      if (rentRes.message) next = appendFeed(next, rentRes.overdue ? 'warning' : 'system', rentRes.message, { pills: [rentRes.overdue ? 'Overdue' : 'Rent Paid'] });
    }
    if (next.lifeSim) {
      const missedRes = checkMissedScheduledDates(next, next.lifeSim.day, next.lifeSim.slot);
      next = missedRes.state;
      for (const mm of missedRes.missedMessages) {
        next = appendFeed(next, 'warning', mm, { pills: ['Stood Up', 'Tension'] });
      }
    }
    next = runPhoneTriggers(next);
    next = appendFeed(next, 'system', res.message, {
      pills: ['Cleared Tension', `+${res.delta} Bond`, ...slotRes.pills],
    });
    return withSnapshot(state, next, true);
  }

  if (action.type === 'SOL_ADVANCE_READY_TIER') {
    if ((state.gameMode ?? 'rpg') !== 'slice_of_life' || !state.lifeSim) return state;
    const base = stripPrevious(state);
    const life = base.lifeSim!;
    const npc = base.entities[action.entityId];
    if (!npc || npc.isPlayer) return state;
    const res = advanceReadyTier(npc, life.day);
    if (!res.ok) {
      return withSnapshot(state, appendFeed(base, 'warning', res.message), false);
    }
    let nextLife = life;
    let extraNote = '';
    const updatedRel = res.entity.relationship;
    if (updatedRel?.tier === 5) {
      const ks = getTier5KeepsakeAndTitle(res.entity, updatedRel.status);
      const existingKs = life.keepsakes ?? [];
      const nextKeepsakes = existingKs.some((k) => k.id === ks.id)
        ? existingKs
        : [...existingKs, { ...ks, entityId: npc.id, day: life.day, routeStatus: updatedRel.status }];
      const nextTitles = Array.from(new Set([...(life.earnedTitles ?? []), ks.titleUnlocked]));
      const nextAlbum = [...(life.memoryAlbum ?? [])];
      if (!nextAlbum.some((m) => m.id === `mem_t5_${npc.id}`)) {
        nextAlbum.push({
          id: `mem_t5_${npc.id}`,
          title: `Tier 5 · ${npc.name}`,
          day: life.day,
          season: life.season,
          venueNodeId: base.currentNodeId,
          entityIds: [npc.id],
          summary: ks.description,
          kind: 'tier5',
        });
      }
      nextLife = {
        ...life,
        keepsakes: nextKeepsakes,
        earnedTitles: nextTitles,
        activeTitle: life.activeTitle ?? ks.titleUnlocked,
        memoryAlbum: nextAlbum,
      };
      extraNote = ` Keepsake: ${ks.name} · Title: “${ks.titleUnlocked}”.`;
    }
    return withSnapshot(
      state,
      appendFeed(
        { ...base, lifeSim: nextLife, entities: { ...base.entities, [npc.id]: res.entity } },
        'system',
        `${res.message}${extraNote}`,
        { pills: [`Tier ${res.entity.relationship?.tier}`, ...(updatedRel?.tier === 5 ? ['Keepsake!'] : [])] },
      ),
      true,
    );
  }

  if (action.type === 'SOL_USE_SNACK') {
    if ((state.gameMode ?? 'rpg') !== 'slice_of_life' || !state.lifeSim) return state;
    const base = stripPrevious(state);
    const life = base.lifeSim!;
    const invIdx = base.inventory.findIndex((e) => e.itemId === action.itemId && e.qty > 0);
    if (invIdx === -1) return state;
    const item = getItemDef(pack, action.itemId);
    if (!item || (!item.energyRestore && !item.moodRestore)) return state;
    const nextInv = base.inventory
      .map((entry, idx) => (idx === invIdx ? { ...entry, qty: entry.qty - 1 } : entry))
      .filter((entry) => entry.qty > 0);
    const energy = Math.min(life.maxEnergy, life.energy + (item.energyRestore ?? 0));
    const mood = Math.min(100, life.mood + (item.moodRestore ?? 0));
    const condition = computeCondition(mood, energy, life.lateNightFatigue);
    const next: GameStateSnapshot = {
      ...base,
      inventory: nextInv,
      lifeSim: { ...life, energy, mood, condition },
    };
    const pills = [
      ...(item.energyRestore ? [`+${item.energyRestore} En`] : []),
      ...(item.moodRestore ? [`+${item.moodRestore} Mood`] : []),
    ];
    return withSnapshot(
      state,
      appendFeed(next, 'system', `Had ${item.name}.`, { pills }),
      true,
    );
  }

  if (action.type === 'SOL_UPDATE_PROFILE') {
    if ((state.gameMode ?? 'rpg') !== 'slice_of_life') return state;
    const ent = state.entities[action.entityId];
    if (!ent) return state;
    const nextAgeRaw = action.patch.age !== undefined ? action.patch.age : ent.lifeProfile?.age;
    const ageCheck = validateAdultAge(nextAgeRaw);
    if (!ageCheck.ok) {
      return withSnapshot(
        state,
        appendFeed(stripPrevious(state), 'warning', ageCheck.error, { pills: ['Age 18+'] }),
        false,
      );
    }
    const existing = ent.lifeProfile;
    const nextPronouns = action.patch.pronouns ?? existing?.pronouns;
    if (!nextPronouns) return state;
    const merged: LifeProfile = {
      ...(existing ?? { age: ageCheck.age, pronouns: nextPronouns }),
      ...action.patch,
      age: ageCheck.age,
      pronouns: nextPronouns,
    };
    const pronounLabel = formatPronounLabel(merged.pronouns);
    const updated: Entity = {
      ...ent,
      age: String(merged.age),
      pronouns: pronounLabel,
      profile: {
        ...(ent.profile ?? {}),
        age: String(merged.age),
        gender: merged.genderIdentity ?? ent.profile?.gender,
        outfit: merged.outfitStyle ?? ent.profile?.outfit,
      },
      lifeProfile: merged,
    };
    return {
      ...state,
      entities: { ...state.entities, [ent.id]: updated },
    };
  }

  if (action.type === 'SOL_OPEN_PHONE') {
    if ((state.gameMode ?? 'rpg') !== 'slice_of_life' || !state.lifeSim) return state;
    const base = stripPrevious(state);
    const next = runPhoneTriggers(base);
    return withSnapshot(state, next, false);
  }

  if (action.type === 'SOL_MARK_THREAD_READ') {
    if ((state.gameMode ?? 'rpg') !== 'slice_of_life' || !state.lifeSim) return state;
    const life = state.lifeSim;
    const phone = ensurePhoneState(life);
    const nextPhone = markThreadRead(phone, action.entityId);
    if (nextPhone === phone) return state;
    return {
      ...state,
      lifeSim: {
        ...life,
        phone: nextPhone,
      },
    };
  }

  if (action.type === 'SOL_REPLY_PHONE_CHOICE') {
    if ((state.gameMode ?? 'rpg') !== 'slice_of_life' || !state.lifeSim) return state;
    const base = stripPrevious(state);
    const res = applyPhoneChoice(base, action.entityId, action.messageId, action.choiceId);
    if (!res.ok) return state;
    const next = appendFeed(res.state, 'system', res.summary, {
      pills: [
        'Phone',
        ...(res.bondDelta ? [`${res.bondDelta >= 0 ? '+' : ''}${res.bondDelta} Bond`] : []),
        ...(res.moodDelta ? [`${res.moodDelta >= 0 ? '+' : ''}${res.moodDelta} Mood`] : []),
        ...(res.scheduledEntry ? ['Scheduled'] : []),
      ],
    });
    return withSnapshot(state, next, false);
  }

  if (action.type === 'SOL_WORK_SHIFT') {
    if ((state.gameMode ?? 'rpg') !== 'slice_of_life' || !state.lifeSim) return state;
    const base = stripPrevious(state);
    const prevDay = base.lifeSim!.day;
    const job = getSolWorldJobs(base).find((j) => j.id === action.jobId);
    if (!job) return state;
    const res = performJobShift(base, job, ruleset, pack);
    if (!res.ok) return state;
    let next = res.slept
      ? syncEntityLocationsForSlot(resetDailyRelationships(res.state))
      : syncEntityLocationsForSlot(res.state);
    next = markStamp(next, 'work_shift');
    if (res.slept) {
      const rentRes = processSundayRentRollover(next, prevDay);
      next = rentRes.state;
      if (rentRes.message) next = appendFeed(next, rentRes.overdue ? 'warning' : 'system', rentRes.message, { pills: [rentRes.overdue ? 'Overdue' : 'Rent Paid'] });
    }
    if (next.lifeSim) {
      const missedRes = checkMissedScheduledDates(next, next.lifeSim.day, next.lifeSim.slot);
      next = missedRes.state;
      for (const mm of missedRes.missedMessages) {
        next = appendFeed(next, 'warning', mm, { pills: ['Stood Up', 'Tension'] });
      }
    }
    next = runPhoneTriggers(next);
    next = appendFeed(next, 'system', res.message, { pills: res.pills });
    return withSnapshot(state, next, true);
  }

  if (action.type === 'SOL_ENROLL_SHIFT') {
    if ((state.gameMode ?? 'rpg') !== 'slice_of_life' || !state.lifeSim) return state;
    const life = state.lifeSim;
    const prev = life.jobProgress?.[action.jobId] ?? { level: 1 as const, shiftsCompleted: 0, enrolled: false };
    return {
      ...state,
      lifeSim: {
        ...life,
        jobProgress: {
          ...(life.jobProgress ?? {}),
          [action.jobId]: { ...prev, enrolled: action.enrolled },
        },
      },
    };
  }

  if (action.type === 'SOL_TRAIN_ACTIVITY') {
    if ((state.gameMode ?? 'rpg') !== 'slice_of_life' || !state.lifeSim) return state;
    const base = stripPrevious(state);
    const prevDay = base.lifeSim!.day;
    const venueNodeId = action.venueNodeId ?? base.currentNodeId;
    const res = performTrainActivity(base, action.statKey, action.label, venueNodeId, ruleset, pack);
    if (!res.ok) return state;
    let next = res.slept
      ? syncEntityLocationsForSlot(resetDailyRelationships(res.state))
      : syncEntityLocationsForSlot(res.state);
    next = markStamp(next, 'train_study');
    if (res.slept) {
      const rentRes = processSundayRentRollover(next, prevDay);
      next = rentRes.state;
      if (rentRes.message) next = appendFeed(next, rentRes.overdue ? 'warning' : 'system', rentRes.message, { pills: [rentRes.overdue ? 'Overdue' : 'Rent Paid'] });
    }
    if (next.lifeSim) {
      const missedRes = checkMissedScheduledDates(next, next.lifeSim.day, next.lifeSim.slot);
      next = missedRes.state;
      for (const mm of missedRes.missedMessages) {
        next = appendFeed(next, 'warning', mm, { pills: ['Stood Up', 'Tension'] });
      }
    }
    next = runPhoneTriggers(next);
    next = appendFeed(next, 'system', res.message, { pills: res.pills });
    return withSnapshot(state, next, true);
  }

  if (action.type === 'SOL_PAY_RENT') {
    if ((state.gameMode ?? 'rpg') !== 'slice_of_life' || !state.lifeSim) return state;
    const base = stripPrevious(state);
    const res = payRentNow(base, action.mode ?? 'pay');
    const next = appendFeed(res.state, res.ok ? 'system' : 'warning', res.message, {
      pills: res.ok ? [action.mode === 'loan' ? 'Harbor Loan' : 'Rent Paid'] : ['Rent'],
    });
    return withSnapshot(state, next, res.ok);
  }

  if (action.type === 'SOL_CLAIM_STAMP_REWARD') {
    if ((state.gameMode ?? 'rpg') !== 'slice_of_life' || !state.lifeSim) return state;
    const base = stripPrevious(state);
    const res = claimWeeklyStampReward(base);
    const next = appendFeed(res.state, res.ok ? 'system' : 'warning', res.message, {
      pills: res.ok ? ['Stamp Bonus', '+60¢'] : ['Stamp Card'],
    });
    return withSnapshot(state, next, res.ok);
  }

  if (action.type === 'SOL_TRIGGER_ENCOUNTER') {
    if ((state.gameMode ?? 'rpg') !== 'slice_of_life' || !state.lifeSim) return state;
    const life = state.lifeSim;
    const worldEvents = getSolWorldEvents(stripPrevious(state));
    const targetId = action.eventId ?? rollStreetEncounter(stripPrevious(state), state.currentNodeId, worldEvents)?.id;
    if (!targetId) return state;
    const ev = worldEvents.find((e) => e.id === targetId);
    return {
      ...state,
      lifeSim: {
        ...life,
        activeEventId: targetId,
        lastEncounterDay: ev?.kind === 'encounter' ? life.day : life.lastEncounterDay,
      },
    };
  }

  if (action.type === 'SOL_CLEAR_ACTIVE_EVENT') {
    if ((state.gameMode ?? 'rpg') !== 'slice_of_life' || !state.lifeSim) return state;
    return {
      ...state,
      lifeSim: {
        ...state.lifeSim,
        activeEventId: null,
      },
    };
  }

  if (action.type === 'SOL_RESOLVE_EVENT_CHOICE') {
    if ((state.gameMode ?? 'rpg') !== 'slice_of_life' || !state.lifeSim) return state;
    const base = stripPrevious(state);
    const ev = getSolWorldEvents(base).find((e) => e.id === action.eventId);
    if (!ev) return state;
    const res = resolveEventChoice(base, ev, action.choiceId);
    const next = appendFeed(res.state, res.ok ? 'system' : 'warning', res.message, { pills: res.pills });
    return withSnapshot(state, next, res.ok);
  }

  if (action.type === 'SOL_COMPLETE_ERRAND') {
    if ((state.gameMode ?? 'rpg') !== 'slice_of_life' || !state.lifeSim) return state;
    const base = stripPrevious(state);
    const life = base.lifeSim!;
    const idx = base.bounties.findIndex((b) => b.id === action.questId && b.status === 'active');
    if (idx === -1) return state;
    const quest = base.bounties[idx];
    const nextBounties = base.bounties.map((b, i) =>
      i === idx ? { ...b, progress: b.requiredCount, status: 'turned_in' as const } : b,
    );
    const nextEntities = { ...base.entities };
    let bondPill = '';
    const giver = Object.values(nextEntities).find(
      (e) => !e.isPlayer && (e.name === quest.giverName || e.lifeProfile?.homeNodeId === quest.giverNodeId),
    );
    if (giver) {
      const rel = giver.relationship ?? createInitialRelationship({ met: true });
      const bRes = applyBondDelta(rel, 25, {
        pace: life.config.bondPace,
        currentDay: life.day,
        source: 'hangout',
      });
      nextEntities[giver.id] = { ...giver, relationship: bRes.relationship };
      bondPill = `+${bRes.appliedDelta} Bond`;
    }
    let next: GameStateSnapshot = {
      ...base,
      bounties: nextBounties,
      entities: nextEntities,
      currencies: { ...base.currencies, gold: (base.currencies.gold ?? 0) + quest.rewardGold },
    };
    next = markStamp(next, 'visit_errand');
    next = appendFeed(
      next,
      'quest',
      `Errand completed: ${quest.title} (+${quest.rewardGold}¢${bondPill ? `, ${bondPill} with ${giver?.name}` : ''}).`,
      { pills: ['Errand', `+${quest.rewardGold}¢`, ...(bondPill ? [bondPill] : [])] },
    );
    return withSnapshot(state, next, true);
  }

  if (action.type === 'SOL_SCHEDULE_DATE') {
    if ((state.gameMode ?? 'rpg') !== 'slice_of_life' || !state.lifeSim) return state;
    const base = stripPrevious(state);
    const res = scheduleDate(base, action);
    const next = appendFeed(res.state, res.conflicts.length > 0 ? 'warning' : res.ok ? 'system' : 'warning', res.message, {
      pills: res.ok ? (res.conflicts.length > 0 ? ['Conflict!', 'Scheduled'] : ['Scheduled']) : ['Date'],
    });
    return withSnapshot(state, next, false);
  }

  if (action.type === 'SOL_CANCEL_DATE') {
    if ((state.gameMode ?? 'rpg') !== 'slice_of_life' || !state.lifeSim) return state;
    const base = stripPrevious(state);
    const res = cancelScheduledDate(base, action.dateId);
    const next = appendFeed(res.state, 'system', res.message, { pills: ['Cancelled'] });
    return withSnapshot(state, next, false);
  }

  if (action.type === 'SOL_START_DATE') {
    if ((state.gameMode ?? 'rpg') !== 'slice_of_life' || !state.lifeSim) return state;
    const base = stripPrevious(state);
    const res = startDateSession(base, action.entityIds, action.venueNodeId ?? base.currentNodeId, action.profileId ?? 'date');
    if (!res.ok) {
      return withSnapshot(state, appendFeed(base, 'warning', res.message), false);
    }
    return withSnapshot(state, appendFeed(res.state, 'system', res.message, { pills: ['ScenePulse'] }), false);
  }

  if (action.type === 'SOL_SCENE_BEAT') {
    if ((state.gameMode ?? 'rpg') !== 'slice_of_life' || !state.lifeSim?.activeDate) return state;
    const base = stripPrevious(state);
    const life = base.lifeSim!;
    if (action.quickResolve) {
      const profile = getSceneProfile(life.activeDate!.profileId);
      const resolved = quickResolveScenePulse(life.activeDate!, profile);
      const next: GameStateSnapshot = {
        ...base,
        lifeSim: { ...life, activeDate: resolved },
      };
      return withSnapshot(state, appendFeed(next, 'system', resolved.summary ?? 'Quick-resolved scene.', { pills: ['Quick Resolve'] }), false);
    }
    const res = applyDateSceneBeat(base, { actionId: action.actionId, freeformText: action.freeformText });
    if (!res.ok) return state;
    return withSnapshot(state, res.state, false);
  }

  if (action.type === 'SOL_APPLY_MINIGAME_RESULT') {
    if ((state.gameMode ?? 'rpg') !== 'slice_of_life' || !state.lifeSim) return state;
    const base = stripPrevious(state);
    const res = applyMinigameBonusToDate(base, action.game, action.score);
    return withSnapshot(
      state,
      appendFeed(res.state, 'system', res.message, {
        pills: ['Minigame', `${Math.round(action.score)}/100`, ...(res.revealedTag ? [`#${res.revealedTag}`] : [])],
      }),
      false,
    );
  }

  if (action.type === 'SOL_TOGGLE_SCENE_PULSE') {
    if ((state.gameMode ?? 'rpg') !== 'slice_of_life' || !state.lifeSim) return state;
    return {
      ...state,
      lifeSim: { ...state.lifeSim, showScenePulse: action.visible },
    };
  }

  if (action.type === 'SOL_SET_ACTIVE_TITLE') {
    if ((state.gameMode ?? 'rpg') !== 'slice_of_life' || !state.lifeSim) return state;
    return {
      ...state,
      lifeSim: { ...state.lifeSim, activeTitle: action.title },
    };
  }

  if (action.type === 'SOL_EQUIP_OUTFIT') {
    if ((state.gameMode ?? 'rpg') !== 'slice_of_life' || !state.lifeSim) return state;
    const player = state.partyIds.map((id) => state.entities[id]).find((e) => e?.isPlayer);
    if (!player?.lifeProfile) return state;
    const style = action.outfitStyle.trim().toLowerCase() || 'casual';
    return withSnapshot(
      state,
      appendFeed(
        {
          ...stripPrevious(state),
          entities: {
            ...state.entities,
            [player.id]: {
              ...player,
              lifeProfile: { ...player.lifeProfile, outfitStyle: style },
            },
          },
        },
        'system',
        `Changed outfit style to ${style}.`,
        { pills: [`Outfit: ${style}`] },
      ),
      false,
    );
  }

  if (action.type === 'EDIT_FEED_ENTRY') {
    const cleaned = action.text.trim();
    if (!cleaned) return state;
    return withSnapshot(
      state,
      {
        ...stripPrevious(state),
        feed: state.feed.map((entry) =>
          entry.id === action.entryId ? { ...entry, text: cleaned, romaji: undefined } : entry,
        ),
      },
      false,
    );
  }

  if (action.type === 'SWIPE_FEED_ENTRY') {
    return {
      ...state,
      feed: state.feed.map((entry) => {
        if (entry.id !== action.entryId || !entry.alternatives || entry.alternatives.length < 2) {
          return entry;
        }
        const len = entry.alternatives.length;
        const cur = entry.activeAltIndex ?? 0;
        const nextIdx = (cur + (action.direction === 'next' ? 1 : -1) + len) % len;
        return {
          ...entry,
          text: entry.alternatives[nextIdx],
          activeAltIndex: nextIdx,
        };
      }),
    };
  }

  if (action.type === 'SOL_PROMOTE_AMBIENT_NPC') {
    if ((state.gameMode ?? 'rpg') !== 'slice_of_life' || !state.lifeSim) return state;
    const base = stripPrevious(state);
    const res = promoteAmbientNpcToBonds(base, action.ambientId, pack, action.options);
    if (!res.ok) {
      return withSnapshot(state, appendFeed(base, 'warning', res.message, { pills: ['Age 18+'] }), false);
    }
    return withSnapshot(state, appendFeed(res.state, 'system', res.message, { pills: ['Promoted'] }), false);
  }

  if (action.type === 'SOL_ADD_CUSTOM_CONTACT') {
    if ((state.gameMode ?? 'rpg') !== 'slice_of_life' || !state.lifeSim) return state;
    const base = stripPrevious(state);
    const res = createCustomBondContact(base, pack, action);
    if (!res.ok) {
      return withSnapshot(state, appendFeed(base, 'warning', res.message, { pills: ['Age 18+'] }), false);
    }
    return withSnapshot(state, appendFeed(res.state, 'system', res.message, { pills: ['New Contact'] }), false);
  }

  if (action.type === 'SOL_ARCHIVE_NPC') {
    if ((state.gameMode ?? 'rpg') !== 'slice_of_life' || !state.lifeSim) return state;
    const npc = state.entities[action.entityId];
    if (!npc || npc.isPlayer || !npc.relationship) return state;
    return {
      ...state,
      entities: {
        ...state.entities,
        [npc.id]: {
          ...npc,
          relationship: { ...npc.relationship, archived: action.archived },
        },
      },
    };
  }

  if (action.type === 'SOL_APPEND_PHONE_AI_REPLY') {
    if ((state.gameMode ?? 'rpg') !== 'slice_of_life' || !state.lifeSim) return state;
    const npc = state.entities[action.entityId];
    const pText = action.playerText.trim().slice(0, 280);
    const nReply = action.npcReply.trim().slice(0, 280);
    if (!npc || npc.isPlayer || npc.relationship?.archived || !pText || !nReply) return state;
    const life = state.lifeSim;
    let phone = ensurePhoneState(life);
    const ts = `${life.weekday} · D${life.day} ${life.slot}`;
    phone = appendPhoneMessage(phone, action.entityId, {
      id: `pm_p_${state.nextIdCounter}`,
      sender: 'player',
      text: pText,
      day: life.day,
      slot: life.slot,
      timestampLabel: ts,
    });
    phone = appendPhoneMessage(phone, action.entityId, {
      id: `pm_n_${state.nextIdCounter + 1}`,
      sender: 'npc',
      text: nReply,
      day: life.day,
      slot: life.slot,
      timestampLabel: ts,
    });
    return {
      ...state,
      nextIdCounter: state.nextIdCounter + 2,
      lifeSim: { ...life, phone },
    };
  }

  if (action.type === 'SOL_BEGIN_EXPLICIT_SCENE') {
    if ((state.gameMode ?? 'rpg') !== 'slice_of_life' || state.lifeSim?.config.contentMode !== 'explicit') {
      return state;
    }
    if (state.lifeSim.activeScene) {
      return withSnapshot(
        state,
        appendFeed(stripPrevious(state), 'warning', 'An explicit scene is already active — wrap it before starting another.'),
        false,
      );
    }
    const base = stripPrevious(state);
    const created = createActiveExplicitScene(base, action.partnerIds, {
      tempo: action.tempo,
      position: action.position,
      customPosition: action.customPosition,
    });
    if (!created.ok) {
      return withSnapshot(state, appendFeed(base, 'warning', created.reason, { pills: ['Locked'] }), false);
    }
    const names = created.scene.partnerIds.map((id) => base.entities[id]?.name ?? id).join(' & ');
    return withSnapshot(
      state,
      appendFeed(
        { ...base, lifeSim: { ...base.lifeSim!, activeScene: created.scene } },
        'system',
        `Started explicit scene with ${names} (${created.scene.tempo}, ${created.scene.position}).`,
        { pills: ['Explicit Scene', `Heat ${created.scene.heat}/3`] },
      ),
      false,
    );
  }

  if (action.type === 'SOL_EXPLICIT_COMMAND') {
    if (
      (state.gameMode ?? 'rpg') !== 'slice_of_life' ||
      state.lifeSim?.config.contentMode !== 'explicit' ||
      !state.lifeSim?.activeScene
    ) {
      return state;
    }
    if (action.commandId !== 'wrap_scene') {
      const gate = canGroupBeIntimate(state.lifeSim.activeScene.partnerIds, state);
      if (!gate.allowed) {
        return withSnapshot(
          state,
          appendFeed(
            stripPrevious(state),
            'warning',
            `Explicit command blocked (${gate.blockedReasons.join(' | ')}). Wrap the scene or resolve tension first.`,
            { pills: ['Locked'] },
          ),
          false,
        );
      }
    }
    const base = stripPrevious(state);
    const res = applyExplicitCommand(base, {
      commandId: action.commandId,
      tempo: action.tempo,
      note: action.note,
      targetId: action.targetId,
      position: action.position,
      customPosition: action.customPosition,
    });
    if (!res.ok) return state;
    let next = res.state;
    const pills = res.wrapped
      ? ['Scene Ended']
      : [`Heat ${next.lifeSim?.activeScene?.heat ?? 0}/3`, ...(res.discoveryNotes.length > 0 ? ['Discovered!'] : [])];
    next = appendFeed(next, 'system', res.summary, { pills });
    for (const note of res.discoveryNotes) {
      next = appendFeed(next, 'system', note, { pills: ['Discovery'] });
    }
    return withSnapshot(state, next, false);
  }

  if (action.type === 'SOL_SET_EXPLICIT_TEMPO') {
    if (!state.lifeSim?.activeScene) return state;
    return {
      ...state,
      lifeSim: {
        ...state.lifeSim,
        activeScene: { ...state.lifeSim.activeScene, tempo: action.tempo },
      },
    };
  }

  if (action.type === 'SOL_SET_EXPLICIT_TARGET') {
    if (!state.lifeSim?.activeScene) return state;
    return {
      ...state,
      lifeSim: {
        ...state.lifeSim,
        activeScene: { ...state.lifeSim.activeScene, targetId: action.targetId },
      },
    };
  }

  if (action.type === 'SOL_SET_EXPLICIT_POSITION') {
    if (!state.lifeSim?.activeScene) return state;
    return {
      ...state,
      lifeSim: {
        ...state.lifeSim,
        activeScene: {
          ...state.lifeSim.activeScene,
          position: action.position,
          customPosition: action.position === 'custom' ? (action.customPosition ?? state.lifeSim.activeScene.customPosition) : undefined,
        },
      },
    };
  }

  if (action.type === 'SOL_SET_EXPLICIT_PREFS') {
    if (!state.lifeSim) return state;
    const nextBeatLength = action.beatLength ?? state.lifeSim.explicitBeatLength;
    const nextPacing = action.pacing ?? state.lifeSim.explicitPacing;
    return {
      ...state,
      lifeSim: {
        ...state.lifeSim,
        explicitBeatLength: nextBeatLength,
        explicitPacing: nextPacing,
        activeScene: state.lifeSim.activeScene
          ? {
              ...state.lifeSim.activeScene,
              beatLength: nextBeatLength ?? state.lifeSim.activeScene.beatLength,
              pacing: nextPacing ?? state.lifeSim.activeScene.pacing,
            }
          : state.lifeSim.activeScene,
      },
    };
  }

  if (action.type === 'SOL_END_EXPLICIT_SCENE') {
    if (!state.lifeSim?.activeScene) return state;
    const base = stripPrevious(state);
    const res = endExplicitScene(base);
    return withSnapshot(
      state,
      appendFeed(res.state, 'system', res.summary, { pills: ['Scene Ended'] }),
      false,
    );
  }

  if (action.type === 'SOL_UPDATE_SEX_PROFILE') {
    if ((state.gameMode ?? 'rpg') !== 'slice_of_life' || state.lifeSim?.config.contentMode !== 'explicit') {
      return state;
    }
    const npc = state.entities[action.entityId];
    if (!npc || !npc.lifeProfile) return state;
    return {
      ...state,
      entities: {
        ...state.entities,
        [npc.id]: {
          ...npc,
          lifeProfile: { ...npc.lifeProfile, ...action.patch },
        },
      },
    };
  }

  if (action.type === 'SOL_SET_MEMORY_CG') {
    if ((state.gameMode ?? 'rpg') !== 'slice_of_life' || !state.lifeSim) return state;
    const nextAlbum = (state.lifeSim.memoryAlbum ?? []).map((entry) =>
      entry.id === action.memoryId ? { ...entry, cgAssetId: action.assetId } : entry,
    );
    return {
      ...state,
      lifeSim: { ...state.lifeSim, memoryAlbum: nextAlbum },
    };
  }

  if (action.type === 'SOL_FINISH_DATE') {
    if ((state.gameMode ?? 'rpg') !== 'slice_of_life' || !state.lifeSim?.activeDate) return state;
    const base = stripPrevious(state);
    const prevDay = base.lifeSim!.day;
    const res = finishDateSession(base, ruleset, pack);
    if (!res.ok) return state;
    let next = res.slept
      ? syncEntityLocationsForSlot(resetDailyRelationships(res.state))
      : syncEntityLocationsForSlot(res.state);
    if (res.slept) {
      const rentRes = processSundayRentRollover(next, prevDay);
      next = rentRes.state;
      if (rentRes.message) next = appendFeed(next, rentRes.overdue ? 'warning' : 'system', rentRes.message, { pills: [rentRes.overdue ? 'Overdue' : 'Rent Paid'] });
    }
    if (next.lifeSim) {
      const missedRes = checkMissedScheduledDates(next, next.lifeSim.day, next.lifeSim.slot);
      next = missedRes.state;
      for (const mm of missedRes.missedMessages) {
        next = appendFeed(next, 'warning', mm, { pills: ['Stood Up', 'Tension'] });
      }
    }
    next = runPhoneTriggers(next);
    next = appendFeed(next, 'system', res.message, { pills: res.pills });
    return withSnapshot(state, next, true);
  }

  if (action.type === 'SOL_PASS_SLOT') {
    if ((state.gameMode ?? 'rpg') !== 'slice_of_life') return state;
    const base = stripPrevious(state);
    const prevDay = base.lifeSim?.day ?? 1;
    const res =
      (action.mode ?? 'relax') === 'relax'
        ? relaxLifeSlot(base, ruleset, pack)
        : advanceLifeSlot(base, ruleset, pack, {
            strenuous: action.strenuous,
            energyDelta: action.energyDelta,
            moodDelta: action.moodDelta,
            reason: action.reason,
          });
    let next = res.slept
      ? syncEntityLocationsForSlot(resetDailyRelationships(res.state))
      : syncEntityLocationsForSlot(res.state);
    if (res.slept) {
      const rentRes = processSundayRentRollover(next, prevDay);
      next = rentRes.state;
      if (rentRes.message) next = appendFeed(next, rentRes.overdue ? 'warning' : 'system', rentRes.message, { pills: [rentRes.overdue ? 'Overdue' : 'Rent Paid'] });
    }
    if (next.lifeSim) {
      const missedRes = checkMissedScheduledDates(next, next.lifeSim.day, next.lifeSim.slot);
      next = missedRes.state;
      for (const mm of missedRes.missedMessages) {
        next = appendFeed(next, 'warning', mm, { pills: ['Stood Up', 'Tension'] });
      }
    }
    next = runPhoneTriggers(next);
    for (const msg of res.messages) {
      next = appendFeed(next, 'system', msg, { pills: res.pills });
    }
    return withSnapshot(state, next, true);
  }

  if (action.type === 'SOL_SLEEP') {
    if ((state.gameMode ?? 'rpg') !== 'slice_of_life') return state;
    const base = stripPrevious(state);
    const prevDay = base.lifeSim?.day ?? 1;
    const res = sleepLifeRollover(base, ruleset, pack, {
      lateNight: action.lateNight,
      reason: action.reason,
    });
    let next = syncEntityLocationsForSlot(resetDailyRelationships(res.state));
    const rentRes = processSundayRentRollover(next, prevDay);
    next = rentRes.state;
    if (rentRes.message) next = appendFeed(next, rentRes.overdue ? 'warning' : 'system', rentRes.message, { pills: [rentRes.overdue ? 'Overdue' : 'Rent Paid'] });
    if (next.lifeSim) {
      const missedRes = checkMissedScheduledDates(next, next.lifeSim.day, next.lifeSim.slot);
      next = missedRes.state;
      for (const mm of missedRes.missedMessages) {
        next = appendFeed(next, 'warning', mm, { pills: ['Stood Up', 'Tension'] });
      }
    }
    next = runPhoneTriggers(next);
    for (const msg of res.messages) {
      next = appendFeed(next, 'system', msg, { pills: res.pills });
    }
    return withSnapshot(state, next, true);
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
        op.op === 'grant_xp' ||
        op.op === 'adjust_bond' ||
        op.op === 'adjust_life_stat' ||
        op.op === 'adjust_energy_mood' ||
        op.op === 'gift_item' ||
        op.op === 'log_relationship_milestone' ||
        op.op === 'propose_date' ||
        op.op === 'send_phone_ping' ||
        op.op === 'update_life_profile_discovery' ||
        op.op === 'begin_scene' ||
        op.op === 'escalate_intimacy'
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

    const preTurnFeed = next.feed;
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
        npcSheetSchema: action.npcSheetSchema,
      },
    );
    next = extraRes.state;

    if (action.asSwipeAlternative && next.feed.length > preTurnFeed.length) {
      const playerId = next.partyIds.map((id) => next.entities[id]).find((e) => e?.isPlayer)?.id;
      const appended = next.feed.slice(preTurnFeed.length);
      const newSegments = appended.filter((e) => e.kind === 'speech' || e.kind === 'narration');
      const newWarnings = appended.filter((e) => e.kind !== 'speech' && e.kind !== 'narration');
      let targetIdx = -1;
      for (let i = preTurnFeed.length - 1; i >= 0; i -= 1) {
        const entry = preTurnFeed[i];
        if ((entry.kind === 'speech' || entry.kind === 'narration') && entry.speaker?.id !== playerId) {
          targetIdx = i;
          break;
        }
      }
      if (targetIdx >= 0 && newSegments.length > 0) {
        const target = preTurnFeed[targetIdx];
        const baseAlts =
          target.alternatives && target.alternatives.length > 0 ? target.alternatives : [target.text];
        const altText = newSegments.map((e) => e.text).join('\n\n');
        const nextAlts = [...baseAlts, altText];
        const lastSeg = newSegments[newSegments.length - 1];
        const updatedTarget = {
          ...target,
          text: altText,
          romaji: newSegments.length === 1 ? newSegments[0].romaji : undefined,
          alternatives: nextAlts,
          activeAltIndex: nextAlts.length - 1,
          usagePill: lastSeg.usagePill ?? target.usagePill,
          inspectorId: lastSeg.inspectorId ?? target.inspectorId,
        };
        next = {
          ...next,
          feed: [
            ...preTurnFeed.map((entry, idx) => (idx === targetIdx ? updatedTarget : entry)),
            ...newWarnings,
          ],
        };
      }
    }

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
      const isSol = (base.gameMode ?? 'rpg') === 'slice_of_life' && Boolean(base.lifeSim);
      const currentNode = findWorldNode(pack, base, base.currentNodeId);
      const normTarget = action.toNodeId.trim().toLowerCase();
      const exit = currentNode?.exits.find(
        (e) =>
          e.toNodeId === action.toNodeId ||
          e.label.replace(/\s*\(Uncharted\)\s*$/i, '').trim().toLowerCase() === normTarget,
      );
      const resolvedNodeId = exit?.toNodeId ?? action.toNodeId;
      if (resolvedNodeId === base.currentNodeId) return state;
      const isFastTravel =
        !exit &&
        Boolean((action.allowFastTravel || isSol) && base.visitedNodeIds.includes(resolvedNodeId));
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

      // Free movement between town venues in Slice of Life costs 0 slots, 0 Energy, 0 minutes.
      const travelMinutes = isSol ? 0 : (exit?.travelMinutes ?? 15);
      let next = base;
      const clockRes = isSol
        ? { state: next, messages: [] as string[] }
        : advanceClockMinutes(next, travelMinutes, ruleset, pack);
      next = clockRes.state;
      const visited = next.visitedNodeIds.includes(targetNode.id)
        ? next.visitedNodeIds
        : [...next.visitedNodeIds, targetNode.id];

      const hook = isSol
        ? { bounties: next.bounties, updates: [] as string[] }
        : applyQuestEventHook(next.bounties, 'onNodeEntered', targetNode.id, 1);
      next = {
        ...next,
        currentNodeId: targetNode.id,
        visitedNodeIds: visited,
        bounties: hook.bounties,
      };
      if (isSol && next.lifeSim && !next.lifeSim.activeEventId) {
        const encounter = rollStreetEncounter(next, targetNode.id, getSolWorldEvents(next));
        if (encounter) {
          next = {
            ...next,
            lifeSim: {
              ...next.lifeSim,
              activeEventId: encounter.id,
            },
          };
        }
      }
      next = appendFeed(
        next,
        'narration',
        isSol
          ? `Walked over to ${targetNode.name}. ${targetNode.description}`
          : `${isFastTravel ? 'Returned' : 'Traveled'} to ${targetNode.name} (${travelMinutes}m). ${targetNode.description}`,
        { pills: isSol ? ['Free walk'] : [targetNode.safeZone ? 'Safe Zone' : 'Danger Zone'] },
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
      if ((base.gameMode ?? 'rpg') === 'slice_of_life' && base.lifeSim) {
        const prevDay = base.lifeSim.day;
        const res = sleepLifeRollover(base, ruleset, pack, { reason: 'Turned in for the night.' });
        let next = syncEntityLocationsForSlot(resetDailyRelationships(res.state));
        const rentRes = processSundayRentRollover(next, prevDay);
        next = rentRes.state;
        if (rentRes.message) {
          next = appendFeed(next, rentRes.overdue ? 'warning' : 'system', rentRes.message, {
            pills: [rentRes.overdue ? 'Overdue' : 'Rent Paid'],
          });
        }
        if (next.lifeSim) {
          const missedRes = checkMissedScheduledDates(next, next.lifeSim.day, next.lifeSim.slot);
          next = missedRes.state;
          for (const mm of missedRes.missedMessages) {
            next = appendFeed(next, 'warning', mm, { pills: ['Stood Up', 'Tension'] });
          }
        }
        next = runPhoneTriggers(next);
        for (const m of res.messages) next = appendFeed(next, 'system', m, { pills: res.pills });
        return withSnapshot(state, next, true);
      }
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
