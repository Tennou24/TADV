import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createDefaultLlmSettings, resolveProfileForTask } from '../data/llmDefaults';
import rawRuleset from '../data/mmorpg-ruleset.json';
import rawWorldPack from '../data/mmorpg-world-pack.json';
import {
  createCustomWorldState,
  createEmptyWorldDraft,
  CustomWorldDraft,
  resolveRulesetForState,
  resolveWorldPackForState,
} from '../data/sandboxWorld';
import {
  buildAoiHillWorldState,
  buildHarborlightWorldState,
} from '../data/solTemplates';
import {
  createInitialClock,
  createInitialLifeSimState,
  DEFAULT_SOL_CONFIG,
} from '../engine';
import {
  applyLlmSkillTreeFlavor,
  buildArcHookPrompt,
  buildCacheFirstMessages,
  buildCampaignExportZip,
  buildCompactionPrompt,
  buildDirectorBeatPrompt,
  buildLocalContractsPrompt,
  buildLoreOrganizerPrompt,
  buildNpcSheetGenPrompt,
  buildProtagonistAssistPrompt,
  buildRecruitedCompanionEntity,
  buildSkillTreeGenPrompt,
  buildSolProtagonistAssistPrompt,
  buildSolWorldBuilderPrompt,
  buildWorldAutocompletePrompt,
  buildWorldExpansionPrompt,
  callLlmChatCompletion,
  createInitialGameState,
  createOfflineArcHook,
  createOfflineCompactionDraft,
  createOfflineDirectorBeat,
  createOfflineExpandedNode,
  createOfflineLocalContracts,
  dispatchGameActionWithEvents,
  ensureEntitySkillTree,
  estimateContextTokens,
  findWorldNode,
  formatUsagePill,
  GameAction,
  importCampaignFromZipBytes,
  matchRelevantCodex,
  mergeSolWorldPatchIntoDraft,
  mergeWorldPatchIntoDraft,
  migrateGameState,
  parseArcHookJson,
  parseCompactionJson,
  parseDirectorBeatJson,
  parseExpandedNodeJson,
  parseLocalContractsJson,
  parseProtagonistAssistJson,
  parseSolProtagonistAssistJson,
  parseSolWorldBuilderJson,
  parseWorldBuilderJson,
  recalculateEntityDerived,
  repairAndValidateTurnEnvelope,
  stripPrevious,
  triggerBrowserZipDownload,
} from '../engine';
import { hapticAlert, hapticHeavy, hapticRoll, hapticTap } from '../platform/haptics';
import {
  AutoBackupEntry,
  CombatAnimEvent,
  Entity,
  GameState,
  NodeExit,
  PendingRollRequest,
  PlayMode,
  Role,
  StoryArc,
  WorldPack,
  WorldPackSchema,
} from '../types/game';
import {
  ApiProfile,
  CompactionDraft,
  EMPTY_USAGE_TOTALS,
  LlmGlobalSettings,
  PendingExpansionState,
  PendingLlmFailure,
  RequestInspectorRecord,
} from '../types/llm';
import { Ruleset, RulesetSchema } from '../types/ruleset';
import {
  ACTIVE_CAMPAIGN_ID_SETTING_KEY,
  deleteCampaignState,
  listSavedCampaignCopies,
  loadCampaignState,
  loadGlobalSetting,
  saveCampaignState,
  saveGlobalSetting,
  SavedCampaignRecord,
} from './db';
import {
  addUsageToTotals,
  loadInspectorLogs,
  loadLlmSettings,
  loadRollingBackups,
  pushRollingBackup,
  saveInspectorLogs,
  saveLlmSettings,
} from './llmSettings';

export const ACTIVE_RULESET: Ruleset = RulesetSchema.parse(rawRuleset);
export const ACTIVE_WORLD_PACK: WorldPack = WorldPackSchema.parse(rawWorldPack) as WorldPack;

export type SaveStatus = 'saving' | 'saved' | 'error';

export interface StartCampaignOptions {
  campaignName: string;
  heroName?: string;
  playMode: PlayMode;
}

function isCompatibleCampaignState(state: GameState | null | undefined): state is GameState {
  return Boolean(
    state &&
      state.campaignId &&
      state.rulesetId === ACTIVE_RULESET.id &&
      state.version === 1,
  );
}

function migrateLoadedCampaign(state: GameState | null | undefined, campaignId: string): GameState | null {
  if (!isCompatibleCampaignState(state)) return null;
  try {
    // Keep every save field (including portrait references) while canonicalizing the record ID.
    return migrateGameState({ ...state, campaignId });
  } catch (err) {
    console.warn(`Could not migrate campaign "${campaignId}":`, err);
    return null;
  }
}

function getEventDurationMs(event: CombatAnimEvent, fastForward: boolean): number {
  if (event.type === 'victory' || event.type === 'defeat' || event.type === 'yield') return 0;
  if (fastForward) {
    if (event.crit || event.type === 'phase_shift' || event.type === 'interrupt') return 420;
    if (event.type === 'telegraph') return 360;
    if (event.type === 'attack' || event.type === 'skill') return 260;
    if (event.type === 'encounter_start') return 240;
    return 200;
  }
  if (event.type === 'phase_shift' || event.type === 'interrupt') return 1180;
  if (event.type === 'telegraph') return 980;
  if (event.crit) return 1080;
  if (event.type === 'attack' || event.type === 'skill') return 900;
  if (event.type === 'heal' || event.type === 'guard' || event.type === 'buff' || event.type === 'death_save') {
    return 760;
  }
  if (event.type === 'encounter_start') return 680;
  return 560;
}

export function isProfileConfigured(profile: ApiProfile | undefined): boolean {
  if (!profile) return false;
  if (!profile.baseUrl.trim() || !profile.model.trim()) return false;
  if (profile.provider === 'openrouter') {
    return profile.apiKey.trim().length > 0;
  }
  // Custom OAI-Compat (e.g. Ollama / LM Studio) may not require a key
  return true;
}

export function useGameStore() {
  const [state, setState] = useState<GameState>(() =>
    createCustomWorldState(createEmptyWorldDraft(), ACTIVE_RULESET, {
      campaignId: 'world_placeholder',
    }),
  );
  const stateRef = useRef<GameState>(state);
  stateRef.current = state;

  const activeRuleset = useMemo(() => resolveRulesetForState(state, ACTIVE_RULESET), [state]);
  const activePack = useMemo(() => resolveWorldPackForState(state, ACTIVE_WORLD_PACK), [state]);
  const getLiveRuleset = useCallback((s: GameState) => resolveRulesetForState(s, ACTIVE_RULESET), []);
  const getLivePack = useCallback((s: GameState) => resolveWorldPackForState(s, ACTIVE_WORLD_PACK), []);

  const [llmSettings, setLlmSettings] = useState<LlmGlobalSettings>(() =>
    createDefaultLlmSettings(),
  );
  const llmSettingsRef = useRef<LlmGlobalSettings>(llmSettings);
  llmSettingsRef.current = llmSettings;

  const [inspectorLogs, setInspectorLogs] = useState<RequestInspectorRecord[]>([]);
  const inspectorLogsRef = useRef<RequestInspectorRecord[]>([]);
  inspectorLogsRef.current = inspectorLogs;

  const [llmBusy, setLlmBusy] = useState(false);
  const [llmFailure, setLlmFailure] = useState<PendingLlmFailure | null>(null);
  const [pendingExpansion, setPendingExpansion] = useState<PendingExpansionState | null>(null);
  const [compactionDraft, setCompactionDraft] = useState<CompactionDraft | null>(null);
  const [rollingBackups, setRollingBackups] = useState<AutoBackupEntry[]>([]);
  const [savedCopies, setSavedCopies] = useState<SavedCampaignRecord[]>([]);
  const savedCopiesRef = useRef<SavedCampaignRecord[]>(savedCopies);
  savedCopiesRef.current = savedCopies;
  const [hydrated, setHydrated] = useState(false);
  const hydratedRef = useRef(false);
  const [showWelcome, setShowWelcome] = useState(true);
  const showWelcomeRef = useRef(true);
  const [activeCampaignId, setActiveCampaignId] = useState<string | null>(null);
  const activeCampaignIdRef = useRef<string | null>(null);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('saved');

  const mountedRef = useRef(false);
  const campaignTransitionRef = useRef(0);
  const llmGenerationRef = useRef(0);
  const sendTurnInFlightRef = useRef(false);
  const compactionMetaRef = useRef<{ campaignId: string; feedLength: number } | null>(null);
  const compactionDraftRef = useRef<CompactionDraft | null>(null);
  compactionDraftRef.current = compactionDraft;
  const campaignListRequestRef = useRef(0);
  const backupRefreshRequestRef = useRef(0);
  const saveRequestRef = useRef(0);
  const lastSaveStateRef = useRef<GameState | null>(null);
  const pendingCampaignWritesRef = useRef(new Map<Promise<boolean>, string>());
  const campaignWriteChainsRef = useRef(new Map<string, Promise<boolean>>());
  const activeCampaignIdWriteRef = useRef<Promise<void>>(Promise.resolve());

  // Transient JRPG combat animation queue (never persisted to IndexedDB)
  const [animQueue, setAnimQueue] = useState<CombatAnimEvent[]>([]);
  const [activeEvent, setActiveEvent] = useState<CombatAnimEvent | null>(null);
  const [lastEnemies, setLastEnemies] = useState<Record<string, Entity>>({});
  const [lastTurnOrder, setLastTurnOrder] = useState<
    { entityId: string; band: 'Melee' | 'Close' | 'Far'; team: 'party' | 'enemy' }[]
  >([]);

  const commitSavedCopies = useCallback((copies: SavedCampaignRecord[]) => {
    savedCopiesRef.current = copies;
    if (mountedRef.current) setSavedCopies(copies);
  }, []);

  const refreshCampaignList = useCallback(async (): Promise<SavedCampaignRecord[]> => {
    const requestId = ++campaignListRequestRef.current;
    const copies = await listSavedCampaignCopies();
    if (mountedRef.current && requestId === campaignListRequestRef.current) {
      commitSavedCopies(copies);
    }
    return copies;
  }, [commitSavedCopies]);

  const upsertCampaignCopy = useCallback(
    (target: GameState) => {
      const record: SavedCampaignRecord = {
        campaignId: target.campaignId,
        name: target.campaignName,
        updatedAt: Date.now(),
        state: target,
      };
      const copies = [
        record,
        ...savedCopiesRef.current.filter((copy) => copy.campaignId !== target.campaignId),
      ].sort((a, b) => b.updatedAt - a.updatedAt);
      commitSavedCopies(copies);
    },
    [commitSavedCopies],
  );

  const invalidatePendingSaveStatus = useCallback(() => {
    saveRequestRef.current += 1;
    lastSaveStateRef.current = null;
  }, []);

  const clearTransientCampaignState = useCallback((next?: GameState) => {
    llmGenerationRef.current += 1;
    sendTurnInFlightRef.current = false;
    compactionMetaRef.current = null;
    setLlmBusy(false);
    setLlmFailure(null);
    setPendingExpansion(null);
    setCompactionDraft(null);
    setAnimQueue([]);
    setActiveEvent(null);
    setLastEnemies(next?.combat?.enemies ?? {});
    setLastTurnOrder(next?.combat?.turnOrder ?? []);
  }, []);

  const persistActiveCampaignId = useCallback((campaignId: string): Promise<void> => {
    const write = activeCampaignIdWriteRef.current
      .catch(() => undefined)
      .then(() => saveGlobalSetting(ACTIVE_CAMPAIGN_ID_SETTING_KEY, campaignId))
      .catch((err: unknown) => {
        console.warn('Could not persist active campaign ID:', err);
      });
    activeCampaignIdWriteRef.current = write;
    return write;
  }, []);

  const activateCampaign = useCallback(
    (next: GameState): Promise<void> => {
      invalidatePendingSaveStatus();
      // Update refs before React state so any render/effect observes one campaign transition.
      activeCampaignIdRef.current = next.campaignId;
      showWelcomeRef.current = false;
      stateRef.current = next;
      clearTransientCampaignState(next);
      setActiveCampaignId(next.campaignId);
      setShowWelcome(false);
      setState(next);
      return persistActiveCampaignId(next.campaignId);
    },
    [clearTransientCampaignState, invalidatePendingSaveStatus, persistActiveCampaignId],
  );

  const writeCampaignState = useCallback((target: GameState, reportStatus = true): Promise<boolean> => {
    let requestId = 0;
    if (reportStatus) {
      requestId = ++saveRequestRef.current;
      lastSaveStateRef.current = target;
      if (mountedRef.current) setSaveStatus('saving');
    }

    // Serialize writes per campaign so an older, slower put cannot overwrite a newer state.
    // Register the chain immediately; deletion waits for these before removing a record.
    const previous = campaignWriteChainsRef.current.get(target.campaignId);
    const request = (previous ?? Promise.resolve(true))
      .catch(() => false)
      .then(() => saveCampaignState(target))
      .catch((err: unknown) => {
        console.warn('Could not persist campaign to IndexedDB:', err);
        return false;
      });
    campaignWriteChainsRef.current.set(target.campaignId, request);
    pendingCampaignWritesRef.current.set(request, target.campaignId);
    void request.then((saved) => {
      pendingCampaignWritesRef.current.delete(request);
      if (campaignWriteChainsRef.current.get(target.campaignId) === request) {
        campaignWriteChainsRef.current.delete(target.campaignId);
      }
      if (
        reportStatus &&
        mountedRef.current &&
        requestId === saveRequestRef.current &&
        activeCampaignIdRef.current === target.campaignId &&
        !showWelcomeRef.current
      ) {
        setSaveStatus(saved ? 'saved' : 'error');
      }
    });
    return request;
  }, []);

  const waitForCampaignWrites = useCallback(async (campaignId: string) => {
    const pending = [...pendingCampaignWritesRef.current.entries()]
      .filter(([, id]) => id === campaignId)
      .map(([request]) => request);
    await Promise.allSettled(pending);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      saveRequestRef.current += 1;
    };
  }, []);

  // Hydrate global settings and saved Worlds. Always greet the user on the Landing Page.
  useEffect(() => {
    let active = true;
    Promise.all([
      loadGlobalSetting<string>(ACTIVE_CAMPAIGN_ID_SETTING_KEY),
      loadLlmSettings(),
      loadInspectorLogs(),
      loadRollingBackups(),
      listSavedCampaignCopies(),
    ])
      .then(([_storedActiveId, loadedLlm, loadedLogs, loadedBackups, loadedCopies]) => {
        if (!active) return;

        llmSettingsRef.current = loadedLlm;
        setLlmSettings(loadedLlm);
        inspectorLogsRef.current = loadedLogs;
        setInspectorLogs(loadedLogs);
        setRollingBackups(loadedBackups);
        commitSavedCopies(loadedCopies);

        activeCampaignIdRef.current = null;
        showWelcomeRef.current = true;
        setActiveCampaignId(null);
        setShowWelcome(true);
        hydratedRef.current = true;
        setHydrated(true);
      })
      .catch((err: unknown) => {
        console.warn('Could not hydrate campaign store:', err);
        if (!active) return;
        activeCampaignIdRef.current = null;
        showWelcomeRef.current = true;
        setActiveCampaignId(null);
        setShowWelcome(true);
        hydratedRef.current = true;
        setHydrated(true);
      });
    return () => {
      active = false;
    };
  }, [commitSavedCopies]);

  // Persist committed campaign state and report the actual IndexedDB result.
  useEffect(() => {
    if (
      !hydrated ||
      showWelcome ||
      !hydratedRef.current ||
      showWelcomeRef.current ||
      stateRef.current !== state ||
      activeCampaignIdRef.current !== state.campaignId ||
      lastSaveStateRef.current === state
    ) {
      return;
    }
    void writeCampaignState(state);
  }, [state, hydrated, showWelcome, activeCampaignId, writeCampaignState]);

  // Persist global LLM settings
  useEffect(() => {
    if (!hydrated) return;
    void saveLlmSettings(llmSettings);
  }, [llmSettings, hydrated]);

  // Persist bounded inspector logs
  useEffect(() => {
    if (!hydrated) return;
    void saveInspectorLogs(inspectorLogs);
  }, [inspectorLogs, hydrated]);

  // Step through queued animation beats cleanly (normal speed vs Auto fast-forward)
  useEffect(() => {
    if (activeEvent) {
      if (activeEvent.type === 'victory' || activeEvent.type === 'defeat' || activeEvent.type === 'yield') return;
      const dur = getEventDurationMs(activeEvent, state.autoRoll);
      const timer = window.setTimeout(() => {
        setActiveEvent(null);
      }, dur);
      return () => window.clearTimeout(timer);
    }

    if (animQueue.length > 0) {
      const [next, ...rest] = animQueue;
      setAnimQueue(rest);
      setActiveEvent(next);
      if (next.type === 'phase_shift' || next.type === 'victory') {
        void hapticHeavy();
      } else if (next.crit && (next.type === 'attack' || next.type === 'skill')) {
        void hapticRoll();
      } else if (next.type === 'telegraph' || next.type === 'interrupt') {
        void hapticRoll();
      } else if ((next.type === 'attack' || next.type === 'skill') && next.hit) {
        void hapticTap();
      } else if (next.type === 'heal') {
        void hapticTap();
      } else if (next.type === 'defeat') {
        void hapticAlert('error');
      }
    }
  }, [activeEvent, animQueue, state.autoRoll]);

  const skipAnimations = useCallback(() => {
    const ending = [activeEvent, ...animQueue].find(
      (ev) => ev?.type === 'victory' || ev?.type === 'defeat' || ev?.type === 'yield',
    );
    setAnimQueue([]);
    setActiveEvent(ending ?? null);
  }, [activeEvent, animQueue]);

  const dismissEndBanner = useCallback(() => {
    setAnimQueue([]);
    setActiveEvent(null);
    setLastEnemies({});
    setLastTurnOrder([]);
  }, []);

  const recordInspector = useCallback((rec: RequestInspectorRecord) => {
    setInspectorLogs((prev) => {
      const next = [rec, ...prev].slice(0, 25);
      inspectorLogsRef.current = next;
      return next;
    });
  }, []);

  const updateLlmSettings = useCallback((updater: LlmGlobalSettings | ((prev: LlmGlobalSettings) => LlmGlobalSettings)) => {
    setLlmSettings((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      llmSettingsRef.current = next;
      return next;
    });
  }, []);

  const resetAllTimeUsage = useCallback(() => {
    updateLlmSettings((prev) => ({
      ...prev,
      allTimeUsage: { ...EMPTY_USAGE_TOTALS },
    }));
  }, [updateLlmSettings]);

  const clearInspectorLogs = useCallback(() => {
    inspectorLogsRef.current = [];
    setInspectorLogs([]);
  }, []);

  const dispatch = useCallback((action: GameAction) => {
    if (action.type === 'RESOLVE_PENDING_ROLL') {
      void hapticRoll();
    } else if (
      action.type === 'COMBAT_ATTACK' ||
      action.type === 'COMBAT_SKILL' ||
      action.type === 'COMBAT_GUARD'
    ) {
      void hapticTap();
    } else if (action.type === 'TURN_IN_BOUNTY' || action.type === 'CRAFT_RECIPE') {
      void hapticAlert('success');
    }

    const prev = stateRef.current;
    const { state: next, events } = dispatchGameActionWithEvents(
      prev,
      action,
      getLiveRuleset(prev),
      getLivePack(prev),
    );

    if (next.combat) {
      setLastEnemies(next.combat.enemies);
      setLastTurnOrder(next.combat.turnOrder);
    } else if (prev.combat) {
      setLastEnemies(prev.combat.enemies);
      setLastTurnOrder(prev.combat.turnOrder);
    }

    if (next.campaignId !== activeCampaignIdRef.current) {
      invalidatePendingSaveStatus();
      activeCampaignIdRef.current = next.campaignId;
      setActiveCampaignId(next.campaignId);
      void persistActiveCampaignId(next.campaignId);
    }
    stateRef.current = next;
    setState(next);

    if (action.type === 'UNDO_LAST' || action.type === 'NEW_CAMPAIGN' || action.type === 'RESET_DEFEAT_TO_TOWN') {
      setAnimQueue([]);
      setActiveEvent(null);
      setLlmFailure(null);
      if (!next.combat) {
        setLastEnemies({});
        setLastTurnOrder([]);
      }
      return;
    }

    if (events.length > 0) {
      setAnimQueue((q) => [...q, ...events]);
    }
  }, [getLivePack, getLiveRuleset, invalidatePendingSaveStatus, persistActiveCampaignId]);

  const sendLlmTurn = useCallback(
    async (
      userMessage: string,
      targetId: string,
      options?: {
        rollResultText?: string;
        skipPlayerEcho?: boolean;
        asSwipeAlternative?: boolean;
        promptFeedEnd?: number;
      },
    ): Promise<boolean> => {
      const cleaned = userMessage.trim();
      if (!cleaned && !options?.rollResultText) return false;
      if (sendTurnInFlightRef.current) return false;

      const settings = llmSettingsRef.current;
      const mainProfile = resolveProfileForTask(settings, 'main_rp');

      // Surface an actionable notice instead of silently swallowing input when no AI profile is ready.
      if (!isProfileConfigured(mainProfile)) {
        setLlmFailure({
          id: `fail_cfg_${Date.now()}`,
          userMessage: cleaned,
          targetId,
          rawOutput: '',
          errorMessage: 'No AI Narrator is configured yet. Open Settings → Narrator to connect OpenRouter or a custom endpoint.',
        });
        return false;
      }

      const reqGen = llmGenerationRef.current;
      const reqCampaignId = stateRef.current.campaignId;
      const isStale = () =>
        !mountedRef.current ||
        llmGenerationRef.current !== reqGen ||
        activeCampaignIdRef.current !== reqCampaignId;

      sendTurnInFlightRef.current = true;
      const preSendState = stateRef.current;
      let postEchoState = preSendState;
      setLlmFailure(null);
      if (!options?.skipPlayerEcho && cleaned) {
        dispatch({ type: 'SEND_FREEFORM_MESSAGE', text: cleaned, targetId });
        postEchoState = stateRef.current;
      }

      setLlmBusy(true);
      let appliedParserOps = false;
      const parserAppliedOpTypes = new Set<string>();
      const NON_IDEMPOTENT_PARSER_OPS = new Set([
        'grant_item',
        'remove_item',
        'adjust_currency',
        'adjust_hp',
        'adjust_mp',
        'advance_time',
        'rest',
        'grant_xp',
        'progress_contract',
        'complete_contract',
        'start_encounter',
        'tick_clock',
      ]);
      try {
        let parsedOpsSummary: string | undefined;
        const liveRuleset = getLiveRuleset(stateRef.current);
        const livePack = getLivePack(stateRef.current);

        const liveState = stateRef.current;
        const promptState =
          typeof options?.promptFeedEnd === 'number' && options.promptFeedEnd >= 0
            ? { ...liveState, feed: liveState.feed.slice(0, options.promptFeedEnd) }
            : liveState;

        // Optional Dedicated Fast Parser First (Parser -> Engine -> Narrator)
        if (settings.dedicatedFastParserFirst && !options?.rollResultText && !options?.asSwipeAlternative) {
          const parserProfile = resolveProfileForTask(settings, 'intent_parser');
          const prevParserBlocks = inspectorLogsRef.current.find(
            (r) =>
              r.task === 'intent_parser' &&
              r.blockBreakdown.length > 0 &&
              (!r.campaignId || r.campaignId === reqCampaignId),
          )?.blockBreakdown;
          const parserPrompt = buildCacheFirstMessages({
            task: 'intent_parser',
            state: stateRef.current,
            ruleset: liveRuleset,
            pack: livePack,
            settings,
            profile: parserProfile,
            userMessage: cleaned,
            targetId,
            previousBlocks: prevParserBlocks,
          });
          const parserRes = await callLlmChatCompletion({
            profile: parserProfile,
            task: 'intent_parser',
            campaignId: reqCampaignId,
            ...parserPrompt,
          });
          if (isStale()) return false;
          recordInspector(parserRes.inspector);
          if (parserRes.ok) {
            updateLlmSettings((prev) => ({
              ...prev,
              allTimeUsage: addUsageToTotals(prev.allTimeUsage, parserRes.usage),
            }));
            const pVal = repairAndValidateTurnEnvelope(parserRes.rawText);
            if (pVal.ok && pVal.envelope.engine_ops.length > 0) {
              parsedOpsSummary = pVal.envelope.engine_ops.map((o) => o.op).join(', ');
              for (const o of pVal.envelope.engine_ops) parserAppliedOpTypes.add(o.op);
              appliedParserOps = true;
              dispatch({
                type: 'APPLY_LLM_TURN',
                envelope: { ...pVal.envelope, segments: [] },
                usage: parserRes.usage,
                npcSheetSchema: settings.npcSheetSchema,
              });
            }
          }
        }

        const prevMainBlocks = inspectorLogsRef.current.find(
          (r) =>
            r.task === 'main_rp' &&
            r.blockBreakdown.length > 0 &&
            !r.strictIsolated &&
            (!r.campaignId || r.campaignId === reqCampaignId),
        )?.blockBreakdown;
        const mainPrompt = buildCacheFirstMessages({
          task: 'main_rp',
          state: promptState,
          ruleset: liveRuleset,
          pack: livePack,
          settings,
          profile: mainProfile,
          userMessage: cleaned,
          targetId,
          rollResultText: options?.rollResultText,
          parsedOpsSummary,
          previousBlocks: prevMainBlocks,
        });

        const res = await callLlmChatCompletion({
          profile: mainProfile,
          task: 'main_rp',
          campaignId: reqCampaignId,
          ...mainPrompt,
        });
        if (isStale()) return false;

        if (!res.ok) {
          if (appliedParserOps) {
            dispatch({ type: 'IMPORT_CAMPAIGN_STATE', imported: postEchoState });
          }
          recordInspector(res.inspector);
          setLlmFailure({
            id: `fail_${Date.now()}`,
            userMessage: cleaned,
            targetId,
            rawOutput: res.rawText,
            errorMessage: res.error ?? 'Request failed.',
            inspectorId: res.inspector.id,
          });
          return false;
        }

        const validated = repairAndValidateTurnEnvelope(res.rawText);
        if (!validated.ok) {
          if (appliedParserOps) {
            dispatch({ type: 'IMPORT_CAMPAIGN_STATE', imported: postEchoState });
          }
          const failedInspector: RequestInspectorRecord = {
            ...res.inspector,
            parseError: validated.error,
          };
          recordInspector(failedInspector);
          setLlmFailure({
            id: `fail_${Date.now()}`,
            userMessage: cleaned,
            targetId,
            rawOutput: res.rawText,
            errorMessage: validated.error,
            inspectorId: failedInspector.id,
          });
          return false;
        }

        const warnings = [...validated.envelope.warnings];
        if (res.usage.cacheFloorWarning) warnings.push(res.usage.cacheFloorWarning);

        const doneInspector: RequestInspectorRecord = {
          ...res.inspector,
          warningPills: warnings.length > 0 ? warnings : undefined,
        };
        recordInspector(doneInspector);

        updateLlmSettings((prev) => ({
          ...prev,
          allTimeUsage: addUsageToTotals(prev.allTimeUsage, res.usage),
        }));

        // Optional Strict Voice Isolation: separate isolated call per speaking companion NPC
        let finalEnvelope = validated.envelope;
        if (
          settings.strictVoiceIsolation &&
          finalEnvelope.segments.filter((s) => s.type === 'speech' && s.speakerId && stateRef.current.entities[s.speakerId] && !stateRef.current.entities[s.speakerId].isPlayer).length > 1
        ) {
          const isolatedSegments = [];
          for (const seg of finalEnvelope.segments) {
            if (
              seg.type === 'speech' &&
              seg.speakerId &&
              stateRef.current.entities[seg.speakerId] &&
              !stateRef.current.entities[seg.speakerId].isPlayer
            ) {
              const isoPrompt = buildCacheFirstMessages({
                task: 'main_rp',
                state: stateRef.current,
                ruleset: liveRuleset,
                pack: livePack,
                settings,
                profile: mainProfile,
                userMessage: `React ONLY in character as ${seg.speaker ?? seg.speakerId} to this beat: "${seg.text}" (Player said: "${cleaned}"). Return 1 speech segment only.`,
                targetId: seg.speakerId,
                strictSingleEntityId: seg.speakerId,
              });
              const isoRes = await callLlmChatCompletion({
                profile: mainProfile,
                task: 'main_rp',
                campaignId: reqCampaignId,
                strictIsolated: true,
                ...isoPrompt,
              });
              if (isStale()) return false;
              recordInspector(isoRes.inspector);
              if (isoRes.ok) {
                const isoParsed = repairAndValidateTurnEnvelope(isoRes.rawText);
                const speechSeg = isoParsed.ok
                  ? isoParsed.envelope.segments.find((x) => x.type === 'speech')
                  : undefined;
                if (speechSeg) {
                  isolatedSegments.push({ ...speechSeg, speakerId: seg.speakerId });
                  continue;
                }
              }
            }
            isolatedSegments.push(seg);
          }
          finalEnvelope = { ...finalEnvelope, segments: isolatedSegments };
        }

        // Prevent fast-parser + main narrator double-applying the same non-idempotent op for one user turn.
        if (appliedParserOps && parserAppliedOpTypes.size > 0 && finalEnvelope.engine_ops.length > 0) {
          const dedupedOps = [];
          const skippedDupes: string[] = [];
          for (const op of finalEnvelope.engine_ops) {
            if (NON_IDEMPOTENT_PARSER_OPS.has(op.op) && parserAppliedOpTypes.has(op.op)) {
              skippedDupes.push(op.op);
            } else {
              dedupedOps.push(op);
            }
          }
          if (skippedDupes.length > 0) {
            finalEnvelope = {
              ...finalEnvelope,
              engine_ops: dedupedOps,
              warnings: [
                ...finalEnvelope.warnings,
                `Deduped parser op(s): ${Array.from(new Set(skippedDupes)).join(', ')}`,
              ],
            };
          }
        }

        // Anti-Roll-Hijack: suppress roll_request whenever combat starts or is already active
        const startsOrInCombat =
          finalEnvelope.engine_ops.some((o) => o.op === 'start_encounter') ||
          Boolean(stateRef.current.combat?.active);

        if (startsOrInCombat && finalEnvelope.roll_request) {
          finalEnvelope = { ...finalEnvelope, roll_request: undefined };
        }

        // If the model requests a dice check (outside combat), pause resolution and show interactive Tap-to-Roll Card!
        if (finalEnvelope.roll_request && !options?.rollResultText && !startsOrInCombat) {
          const rr = finalEnvelope.roll_request;
          const player = stateRef.current.partyIds
            .map((id) => stateRef.current.entities[id])
            .find((e) => e?.isPlayer);
          const actor = (rr.actorId && stateRef.current.entities[rr.actorId]) || player;
          if (actor) {
            const pending: PendingRollRequest = {
              id: `llm_roll_${stateRef.current.nextIdCounter}`,
              label: rr.label,
              actorId: actor.id,
              actorName: actor.name,
              formula: rr.formula || '1d20',
              dc: rr.dc,
              critThreshold: actor.derived.crit_threshold ?? ACTIVE_RULESET.diceRules.baseCritThreshold,
              advantageMode: rr.advantageMode ?? 'normal',
              optionalModifiers: [],
              purpose: {
                kind: 'llm_check',
                label: rr.label,
                originalUserMessage: cleaned,
                targetId,
                contextNote: rr.contextNote,
              },
            };
            dispatch({
              type: 'APPLY_LLM_TURN',
              envelope: { ...finalEnvelope, roll_request: undefined, turn_cost: 'free' },
              usage: res.usage,
              usagePill: formatUsagePill(res.usage),
              inspectorId: doneInspector.id,
              npcSheetSchema: settings.npcSheetSchema,
            });
            dispatch({ type: 'SET_PENDING_LLM_ROLL', request: pending });
            return true;
          }
        }

        dispatch({
          type: 'APPLY_LLM_TURN',
          envelope: finalEnvelope,
          usage: res.usage,
          usagePill: formatUsagePill(res.usage),
          inspectorId: doneInspector.id,
          npcSheetSchema: settings.npcSheetSchema,
          asSwipeAlternative: options?.asSwipeAlternative,
        });

        // Non-destructive auto-compact review draft when context crosses threshold outside combat.
        if (
          settings.autoCompactEnabled &&
          !compactionDraftRef.current &&
          !stateRef.current.combat?.active &&
          stateRef.current.feed.length > 14
        ) {
          const ctx = estimateContextTokens(
            stateRef.current,
            getLivePack(stateRef.current),
            mainProfile.contextBudgetTokens,
          );
          if (ctx.pct >= settings.autoCompactThresholdPct) {
            const safeKeep = 10;
            const feedLen = stateRef.current.feed.length;
            const removeCount = feedLen - safeKeep;
            if (removeCount > 0) {
              const draft = createOfflineCompactionDraft(stateRef.current, removeCount, safeKeep);
              compactionMetaRef.current = { campaignId: stateRef.current.campaignId, feedLength: feedLen };
              setCompactionDraft(draft);
            }
          }
        }
        return true;
      } catch (err) {
        if (isStale()) return false;
        // Transactional rollback: keep the echoed player message so Retry does not drop it.
        dispatch({ type: 'IMPORT_CAMPAIGN_STATE', imported: postEchoState });
        setLlmFailure({
          id: `fail_tx_${Date.now()}`,
          userMessage: cleaned,
          targetId,
          rawOutput: '',
          errorMessage: err instanceof Error ? err.message : 'Turn rolled back cleanly due to unexpected error.',
        });
        return false;
      } finally {
        sendTurnInFlightRef.current = false;
        if (!isStale()) setLlmBusy(false);
      }
    },
    [dispatch, getLivePack, getLiveRuleset, recordInspector, updateLlmSettings],
  );

  // Override roll resolution so `llm_check` automatically feeds immutable result back to LLM
  const resolvePendingRoll = useCallback(
    (advantageMode: 'normal' | 'advantage' | 'disadvantage', enabledModifierIds: string[]) => {
      const pending = stateRef.current.pendingRoll;
      dispatch({ type: 'RESOLVE_PENDING_ROLL', advantageMode, enabledModifierIds });
      if (pending?.purpose.kind === 'llm_check') {
        const lastDice = [...stateRef.current.feed].reverse().find((f) => f.kind === 'dice');
        const rollSummary = lastDice?.text ?? `${pending.label} resolved.`;
        void sendLlmTurn(pending.purpose.originalUserMessage, pending.purpose.targetId, {
          rollResultText: rollSummary,
          skipPlayerEcho: true,
        });
      }
    },
    [dispatch, sendLlmTurn],
  );

  const retryFailedLlmTurn = useCallback(() => {
    if (!llmFailure) return;
    const { userMessage, targetId } = llmFailure;
    setLlmFailure(null);
    void sendLlmTurn(userMessage, targetId, { skipPlayerEcho: true });
  }, [llmFailure, sendLlmTurn]);

  const applyRawEditedLlmTurn = useCallback(
    (rawText: string) => {
      const validated = repairAndValidateTurnEnvelope(rawText);
      if (!validated.ok) {
        setLlmFailure((prev) =>
          prev
            ? { ...prev, rawOutput: rawText, errorMessage: validated.error }
            : prev,
        );
        return;
      }
      setLlmFailure(null);
      dispatch({
        type: 'APPLY_LLM_TURN',
        envelope: validated.envelope,
      });
    },
    [dispatch],
  );

  const testLlmProfile = useCallback(
    async (profile: ApiProfile): Promise<{ ok: boolean; message: string }> => {
      const res = await callLlmChatCompletion({
        profile,
        task: 'main_rp',
        campaignId: stateRef.current.campaignId,
        messages: [
          {
            role: 'system',
            content: 'Reply strictly with JSON: {"segments":[{"type":"narration","text":"OK"}],"turn_cost":"free"}',
          },
          { role: 'user', content: 'Ping.' },
        ],
        blockBreakdown: [],
        prefixDiffs: [],
        totalEstTokens: 32,
        hasExplicitCacheBreakpoints: false,
      });
      recordInspector(res.inspector);
      if (!res.ok) return { ok: false, message: res.error ?? 'Connection failed.' };
      const validated = repairAndValidateTurnEnvelope(res.rawText);
      if (!validated.ok) {
        return {
          ok: false,
          message: `HTTP 200 received, but response was not valid Maverick RP JSON: ${validated.error}`,
        };
      }
      return { ok: true, message: `Connected & verified JSON! ${formatUsagePill(res.usage)}` };
    },
    [recordInspector],
  );

  const runWorldBuilderAi = useCallback(
    async (params: {
      mode: 'organize' | 'autocomplete';
      inputText: string;
      draft: CustomWorldDraft;
      focus?: 'all' | 'overview' | 'lore' | 'races_classes' | 'people' | 'mechanics';
    }): Promise<{ ok: true; draft: CustomWorldDraft; summary: string[] } | { ok: false; error: string }> => {
      const settings = llmSettingsRef.current;
      const profile = resolveProfileForTask(settings, 'world_builder');
      if (!isProfileConfigured(profile)) {
        return {
          ok: false,
          error: 'No AI profile configured yet. Open Settings → Narrator to add your API key & model first.',
        };
      }
      const isSol = params.draft.gameMode === 'slice_of_life';
      const explicitMode = isSol && params.draft.solConfig?.contentMode === 'explicit';
      const prompt = isSol
        ? buildSolWorldBuilderPrompt(params.inputText, {
            explicitMode,
            mode: params.mode,
            existingDraft: params.draft,
          })
        : params.mode === 'organize'
          ? buildLoreOrganizerPrompt(params.inputText, params.draft)
          : buildWorldAutocompletePrompt(params.inputText, params.draft, params.focus ?? 'all');

      setLlmBusy(true);
      try {
        const res = await callLlmChatCompletion({
          profile,
          task: 'world_builder',
          campaignId: 'world_studio_draft',
          messages: [
            { role: 'system', content: 'You are Maverick World Studio AI. Return ONLY a valid raw JSON object matching the requested schema, with no markdown code fences or prose.' },
            { role: 'user', content: prompt },
          ],
          blockBreakdown: [],
          prefixDiffs: [],
          totalEstTokens: Math.ceil(prompt.length / 4),
          hasExplicitCacheBreakpoints: false,
          minMaxTokens: 4096,
        });
        recordInspector(res.inspector);
        if (!res.ok) {
          return { ok: false, error: res.error ?? 'AI World Builder request failed.' };
        }
        updateLlmSettings((prev) => ({
          ...prev,
          allTimeUsage: addUsageToTotals(prev.allTimeUsage, res.usage),
        }));
        if (isSol) {
          const parsedSol = parseSolWorldBuilderJson(res.rawText, { finishReason: res.finishReason, explicitMode });
          if (!parsedSol.ok) return { ok: false, error: parsedSol.error };
          const mergedSol = mergeSolWorldPatchIntoDraft(
            params.draft,
            parsedSol.patch,
            params.mode === 'organize' ? 'overwrite_present' : 'fill_empty',
            explicitMode,
          );
          return { ok: true, draft: mergedSol.draft, summary: mergedSol.summary };
        }
        const parsed = parseWorldBuilderJson(res.rawText, { finishReason: res.finishReason });
        if (!parsed.ok) return { ok: false, error: parsed.error };
        const merged = mergeWorldPatchIntoDraft(
          params.draft,
          parsed.patch,
          params.mode === 'organize' ? 'overwrite_present' : 'fill_empty',
        );
        return { ok: true, draft: merged.draft, summary: merged.summary };
      } finally {
        setLlmBusy(false);
      }
    },
    [recordInspector, updateLlmSettings],
  );

  const runProtagonistAssistAi = useCallback(
    async (
      draft: CustomWorldDraft,
      hint: string,
    ): Promise<{ ok: true; patch: Partial<CustomWorldDraft['protagonist']> } | { ok: false; error: string }> => {
      const settings = llmSettingsRef.current;
      const profile = resolveProfileForTask(settings, 'world_builder');
      if (!isProfileConfigured(profile)) {
        return {
          ok: false,
          error: 'No AI profile configured yet. Open Settings → Narrator to connect an endpoint first.',
        };
      }
      const isSol = draft.gameMode === 'slice_of_life';
      const explicitMode = isSol && draft.solConfig?.contentMode === 'explicit';
      const prompt = isSol
        ? buildSolProtagonistAssistPrompt(draft, hint)
        : buildProtagonistAssistPrompt(draft, hint);
      setLlmBusy(true);
      try {
        const res = await callLlmChatCompletion({
          profile,
          task: 'world_builder',
          campaignId: 'world_studio_draft',
          messages: [
            { role: 'system', content: 'Return ONLY a valid raw JSON object for a character sheet profile, with no markdown code fences or prose.' },
            { role: 'user', content: prompt },
          ],
          blockBreakdown: [],
          prefixDiffs: [],
          totalEstTokens: Math.ceil(prompt.length / 4),
          hasExplicitCacheBreakpoints: false,
          minMaxTokens: 1600,
        });
        recordInspector(res.inspector);
        if (!res.ok) return { ok: false, error: res.error ?? 'Protagonist assist failed.' };
        updateLlmSettings((prev) => ({
          ...prev,
          allTimeUsage: addUsageToTotals(prev.allTimeUsage, res.usage),
        }));
        const parsed = isSol
          ? parseSolProtagonistAssistJson(res.rawText, { finishReason: res.finishReason, explicitMode })
          : parseProtagonistAssistJson(res.rawText, { finishReason: res.finishReason });
        if (!parsed.ok) return { ok: false, error: parsed.error };
        return { ok: true, patch: parsed.data };
      } finally {
        setLlmBusy(false);
      }
    },
    [recordInspector, updateLlmSettings],
  );

  const refreshBackups = useCallback(async () => {
    const requestId = ++backupRefreshRequestRef.current;
    const [rb] = await Promise.all([loadRollingBackups(), refreshCampaignList()]);
    if (mountedRef.current && requestId === backupRefreshRequestRef.current) {
      setRollingBackups(rb);
    }
  }, [refreshCampaignList]);

  const recordRollingSnapshot = useCallback(
    async (label: string, sourceState?: GameState) => {
      if (!llmSettingsRef.current.rollingAutoBackupEnabled || showWelcomeRef.current) return;
      const target = sourceState ?? stateRef.current;
      const entry: AutoBackupEntry = {
        id: `bak_${Date.now()}`,
        label,
        createdAt: Date.now(),
        day: target.clock.day,
        nodeId: target.currentNodeId,
        state: stripPrevious(target),
      };
      const updated = await pushRollingBackup(entry);
      if (mountedRef.current) setRollingBackups(updated);
    },
    [],
  );

  const requestOrExpandExit = useCallback((exit: NodeExit) => {
    setPendingExpansion({
      fromNodeId: stateRef.current.currentNodeId,
      toNodeId: exit.toNodeId,
      label: exit.label,
      rumorHook: exit.rumorHook,
      travelMinutes: exit.travelMinutes,
    });
  }, []);

  const expandUnchartedExit = useCallback(
    async (mode: 'llm' | 'offline'): Promise<{ ok: boolean; message: string }> => {
      const pending = pendingExpansion;
      if (!pending) return { ok: false, message: 'No uncharted exit selected.' };
      const livePack = getLivePack(stateRef.current);
      const fromNode = findWorldNode(livePack, stateRef.current, pending.fromNodeId);
      if (!fromNode) return { ok: false, message: 'Origin room not found.' };

      const profile = resolveProfileForTask(llmSettingsRef.current, 'world_expansion');
      const liveState = stateRef.current;
      const lookupText = `${pending.label} ${pending.rumorHook ?? ''} ${fromNode.name} ${fromNode.region}`;
      const matchedCodex = matchRelevantCodex(liveState.codex ?? [], {
        activeEntityIds: liveState.partyIds,
        recentText: lookupText,
        includeHiddenGm: true,
      });
      const normLabel = pending.label.replace(/\s*\(Uncharted\)\s*$/i, '').trim().toLowerCase();
      const directCodex = (liveState.codex ?? []).find(
        (c) => c.title.trim().toLowerCase() === normLabel,
      );
      const codexPool = [
        ...(directCodex ? [directCodex] : []),
        ...matchedCodex.relevant,
        ...matchedCodex.pinned,
      ];
      const seenCodex = new Set<string>();
      const codexHints = codexPool
        .filter((c) => {
          if (seenCodex.has(c.id)) return false;
          seenCodex.add(c.id);
          return true;
        })
        .slice(0, 8)
        .map((c) => ({ title: c.title, category: c.category, summary: c.summary }));

      const reqGen = llmGenerationRef.current;
      const reqCampaignId = stateRef.current.campaignId;
      const isStale = () =>
        !mountedRef.current ||
        llmGenerationRef.current !== reqGen ||
        activeCampaignIdRef.current !== reqCampaignId;

      let expandedNode;
      if (mode === 'llm' && isProfileConfigured(profile)) {
        setLlmBusy(true);
        try {
          const prompt = buildWorldExpansionPrompt({
            fromNode,
            targetNodeId: pending.toNodeId,
            exitLabel: pending.label,
            rumorHook: pending.rumorHook,
            pack: livePack,
            worldName: liveState.campaignName,
            genre: liveState.worldConfig?.genre,
            tone: liveState.worldConfig?.tone,
            worldBible: liveState.worldConfig?.worldBible,
            codexHints,
          });
          const res = await callLlmChatCompletion({
            profile,
            task: 'world_expansion',
            campaignId: reqCampaignId,
            messages: [
              { role: 'system', content: 'Return ONLY a single raw JSON object (no markdown fences, no commentary).' },
              { role: 'user', content: prompt },
            ],
            blockBreakdown: [],
            prefixDiffs: [],
            totalEstTokens: Math.ceil(prompt.length / 4),
            hasExplicitCacheBreakpoints: false, // Never trigger cache writes on rare one-shot call
            minMaxTokens: 2048,
          });
          if (isStale()) return { ok: false, message: 'Campaign changed; expansion cancelled.' };
          recordInspector(res.inspector);
          if (!res.ok) return { ok: false, message: res.error ?? 'Expansion call failed.' };
          const parsed = parseExpandedNodeJson(res.rawText, {
            fromNode,
            targetNodeId: pending.toNodeId,
            exitLabel: pending.label,
            pack: livePack,
          });
          if (!parsed.ok) return { ok: false, message: parsed.error };
          expandedNode = parsed.node;
          updateLlmSettings((prev) => ({
            ...prev,
            allTimeUsage: addUsageToTotals(prev.allTimeUsage, res.usage),
          }));
        } finally {
          if (!isStale()) setLlmBusy(false);
        }
      } else {
        expandedNode = createOfflineExpandedNode({
          fromNode,
          targetNodeId: pending.toNodeId,
          exitLabel: pending.label,
          rumorHook: pending.rumorHook,
          pack: livePack,
          codexSummary: directCodex?.summary,
        });
      }

      dispatch({
        type: 'COMMIT_EXPANDED_NODE',
        node: expandedNode,
        fromNodeId: pending.fromNodeId,
        travelMinutes: pending.travelMinutes,
      });
      await recordRollingSnapshot(`Expanded: ${expandedNode.name}`);
      setPendingExpansion(null);
      return { ok: true, message: `Discovered ${expandedNode.name}!` };
    },
    [dispatch, getLivePack, pendingExpansion, recordInspector, recordRollingSnapshot, updateLlmSettings],
  );

  const advanceStoryArc = useCallback(
    async (arc: StoryArc, resolutionText: string, mode: 'llm' | 'offline'): Promise<{ ok: boolean; message: string }> => {
      const reqGen = llmGenerationRef.current;
      const reqCampaignId = stateRef.current.campaignId;
      const isStale = () =>
        !mountedRef.current ||
        llmGenerationRef.current !== reqGen ||
        activeCampaignIdRef.current !== reqCampaignId;
      const profile = resolveProfileForTask(llmSettingsRef.current, 'director_beat');
      if (mode === 'llm' && isProfileConfigured(profile)) {
        setLlmBusy(true);
        try {
          const prompt = buildDirectorBeatPrompt(arc, resolutionText);
          const res = await callLlmChatCompletion({
            profile,
            task: 'director_beat',
            campaignId: reqCampaignId,
            messages: [
              { role: 'system', content: 'You are the Story Arc Director. Return strict JSON only.' },
              { role: 'user', content: prompt },
            ],
            blockBreakdown: [],
            prefixDiffs: [],
            totalEstTokens: Math.ceil(prompt.length / 4),
            hasExplicitCacheBreakpoints: false,
          });
          if (isStale()) return { ok: false, message: 'Campaign changed; arc update cancelled.' };
          recordInspector(res.inspector);
          if (!res.ok) return { ok: false, message: res.error ?? 'Director Beat failed.' };
          const parsed = parseDirectorBeatJson(res.rawText);
          if (!parsed.ok) return { ok: false, message: parsed.error };
          updateLlmSettings((prev) => ({
            ...prev,
            allTimeUsage: addUsageToTotals(prev.allTimeUsage, res.usage),
          }));
          dispatch({
            type: 'ADVANCE_STORY_ARC',
            arcId: arc.id,
            completedSummary: parsed.completedSummary,
            consequenceFlags: parsed.consequenceFlags,
            arcCompleted: parsed.arcCompleted,
            nextStage: parsed.nextStage,
          });
          return { ok: true, message: parsed.arcCompleted ? 'Story Arc completed!' : 'Next stage generated!' };
        } finally {
          if (!isStale()) setLlmBusy(false);
        }
      }

      const offline = createOfflineDirectorBeat(arc, resolutionText);
      dispatch({
        type: 'ADVANCE_STORY_ARC',
        arcId: arc.id,
        completedSummary: offline.completedSummary,
        consequenceFlags: offline.consequenceFlags,
        arcCompleted: offline.arcCompleted,
        nextStage: offline.nextStage,
      });
      return { ok: true, message: offline.arcCompleted ? 'Story Arc completed!' : 'Next stage created (offline).' };
    },
    [dispatch, recordInspector, updateLlmSettings],
  );

  const generateArcHook = useCallback(
    async (mode: 'llm' | 'offline'): Promise<{ ok: boolean; message: string }> => {
      const reqGen = llmGenerationRef.current;
      const liveState = stateRef.current;
      const reqCampaignId = liveState.campaignId;
      const isStale = () =>
        !mountedRef.current ||
        llmGenerationRef.current !== reqGen ||
        activeCampaignIdRef.current !== reqCampaignId;
      const livePack = getLivePack(liveState);
      const node = findWorldNode(livePack, liveState, liveState.currentNodeId);
      const profile = resolveProfileForTask(llmSettingsRef.current, 'director_beat');

      if (mode === 'llm' && isProfileConfigured(profile)) {
        setLlmBusy(true);
        try {
          const prompt = buildArcHookPrompt({ state: liveState, pack: livePack, node });
          const res = await callLlmChatCompletion({
            profile,
            task: 'director_beat',
            campaignId: reqCampaignId,
            messages: [
              { role: 'system', content: 'Return strict JSON only for a single Story Arc hook.' },
              { role: 'user', content: prompt },
            ],
            blockBreakdown: [],
            prefixDiffs: [],
            totalEstTokens: Math.ceil(prompt.length / 4),
            hasExplicitCacheBreakpoints: false,
          });
          if (isStale()) return { ok: false, message: 'Campaign changed; arc generation cancelled.' };
          recordInspector(res.inspector);
          if (!res.ok) return { ok: false, message: res.error ?? 'Arc hook generation failed.' };
          const parsed = parseArcHookJson(res.rawText, liveState);
          if (!parsed.ok) return { ok: false, message: parsed.error };
          updateLlmSettings((prev) => ({
            ...prev,
            allTimeUsage: addUsageToTotals(prev.allTimeUsage, res.usage),
          }));
          dispatch({
            type: 'CREATE_STORY_ARC',
            title: parsed.arc.title,
            premise: parsed.arc.premise,
            firstObjective: parsed.arc.currentStage?.objective ?? 'Investigate the lead.',
            arcType: parsed.arc.arcType,
            deadlineDays: parsed.arc.deadlineDay ? Math.max(1, parsed.arc.deadlineDay - liveState.clock.day) : undefined,
          });
          return { ok: true, message: `Created arc: ${parsed.arc.title}` };
        } finally {
          if (!isStale()) setLlmBusy(false);
        }
      }

      const offline = createOfflineArcHook(liveState, node);
      dispatch({
        type: 'CREATE_STORY_ARC',
        title: offline.title,
        premise: offline.premise,
        firstObjective: offline.currentStage?.objective ?? 'Investigate the lead.',
        arcType: offline.arcType,
      });
      return { ok: true, message: `Created arc (offline): ${offline.title}` };
    },
    [dispatch, getLivePack, recordInspector, updateLlmSettings],
  );

  const generateLocalContracts = useCallback(
    async (mode: 'llm' | 'offline'): Promise<{ ok: boolean; message: string }> => {
      const reqGen = llmGenerationRef.current;
      const liveState = stateRef.current;
      const reqCampaignId = liveState.campaignId;
      const isStale = () =>
        !mountedRef.current ||
        llmGenerationRef.current !== reqGen ||
        activeCampaignIdRef.current !== reqCampaignId;
      const livePack = getLivePack(liveState);
      const node = findWorldNode(livePack, liveState, liveState.currentNodeId);
      const profile = resolveProfileForTask(llmSettingsRef.current, 'director_beat');

      if (mode === 'llm' && isProfileConfigured(profile)) {
        setLlmBusy(true);
        try {
          const prompt = buildLocalContractsPrompt({ state: liveState, node });
          const res = await callLlmChatCompletion({
            profile,
            task: 'director_beat',
            campaignId: reqCampaignId,
            messages: [
              { role: 'system', content: 'Return strict JSON only for local RPG contracts.' },
              { role: 'user', content: prompt },
            ],
            blockBreakdown: [],
            prefixDiffs: [],
            totalEstTokens: Math.ceil(prompt.length / 4),
            hasExplicitCacheBreakpoints: false,
          });
          if (isStale()) return { ok: false, message: 'Campaign changed; contract generation cancelled.' };
          recordInspector(res.inspector);
          if (!res.ok) return { ok: false, message: res.error ?? 'Contract generation failed.' };
          const parsed = parseLocalContractsJson(res.rawText, liveState);
          if (!parsed.ok) return { ok: false, message: parsed.error };
          updateLlmSettings((prev) => ({
            ...prev,
            allTimeUsage: addUsageToTotals(prev.allTimeUsage, res.usage),
          }));
          dispatch({ type: 'ADD_CONTRACTS', contracts: parsed.contracts });
          return { ok: true, message: `Added ${parsed.contracts.length} local contract(s).` };
        } finally {
          if (!isStale()) setLlmBusy(false);
        }
      }

      const offline = createOfflineLocalContracts(liveState, node);
      dispatch({ type: 'ADD_CONTRACTS', contracts: offline });
      return { ok: true, message: `Added ${offline.length} local contract(s) (offline).` };
    },
    [dispatch, getLivePack, recordInspector, updateLlmSettings],
  );

  const recruitCompanion = useCallback(
    async (params: {
      name: string;
      role: Role;
      concept: string;
      addToParty: boolean;
      mode: 'llm' | 'offline';
    }): Promise<{ ok: boolean; message: string }> => {
      if (stateRef.current.combat?.active) {
        return { ok: false, message: 'Cannot recruit companions during active combat.' };
      }
      const reqGen = llmGenerationRef.current;
      const reqCampaignId = stateRef.current.campaignId;
      const isStale = () =>
        !mountedRef.current ||
        llmGenerationRef.current !== reqGen ||
        activeCampaignIdRef.current !== reqCampaignId;
      const schema = llmSettingsRef.current.npcSheetSchema;
      const profile = resolveProfileForTask(llmSettingsRef.current, 'npc_sheet_gen');
      let rawJson: string | undefined;

      if (params.mode === 'llm' && isProfileConfigured(profile)) {
        setLlmBusy(true);
        try {
          const prompt = buildNpcSheetGenPrompt({
            name: params.name,
            role: params.role,
            concept: params.concept,
            schema,
          });
          const editableNpcBlock = (llmSettingsRef.current.promptBlocksByTask.npc_sheet_gen ?? [])
            .find((b) => b.enabled && b.role === 'system')?.content?.trim();
          const res = await callLlmChatCompletion({
            profile,
            task: 'npc_sheet_gen',
            campaignId: reqCampaignId,
            messages: [
              {
                role: 'system',
                content: editableNpcBlock || 'Generate one RPG companion sheet in strict JSON only.',
              },
              { role: 'user', content: prompt },
            ],
            blockBreakdown: [],
            prefixDiffs: [],
            totalEstTokens: Math.ceil(prompt.length / 4),
            hasExplicitCacheBreakpoints: false,
          });
          if (isStale()) return { ok: false, message: 'Campaign changed; recruitment cancelled.' };
          recordInspector(res.inspector);
          if (!res.ok) return { ok: false, message: res.error ?? 'NPC Sheet Gen failed.' };
          rawJson = res.rawText;
          updateLlmSettings((prev) => ({
            ...prev,
            allTimeUsage: addUsageToTotals(prev.allTimeUsage, res.usage),
          }));
        } finally {
          if (!isStale()) setLlmBusy(false);
        }
      }
      if (stateRef.current.combat?.active) {
        return { ok: false, message: 'Cannot recruit companions during active combat.' };
      }

      const player = stateRef.current.partyIds
        .map((id) => stateRef.current.entities[id])
        .find((e) => e?.isPlayer);
      const id = `npc_rec_${stateRef.current.nextIdCounter}_${Math.random().toString(36).slice(2, 5)}`;
      const entity = buildRecruitedCompanionEntity({
        id,
        name: params.name,
        role: params.role,
        concept: params.concept,
        schema,
        rawJson,
        ruleset: getLiveRuleset(stateRef.current),
        pack: getLivePack(stateRef.current),
        level: player?.level ?? 1,
        currentNodeId: stateRef.current.currentNodeId,
      });

      dispatch({ type: 'RECRUIT_COMPANION', entity, addToParty: params.addToParty });
      return { ok: true, message: `Recruited ${entity.name} (${entity.role})!` };
    },
    [dispatch, getLivePack, getLiveRuleset, recordInspector, updateLlmSettings],
  );

  const personalizeSkillTreeAi = useCallback(
    async (entityId: string): Promise<{ ok: boolean; message: string }> => {
      const reqGen = llmGenerationRef.current;
      const reqCampaignId = stateRef.current.campaignId;
      const isStale = () =>
        !mountedRef.current ||
        llmGenerationRef.current !== reqGen ||
        activeCampaignIdRef.current !== reqCampaignId;
      const entity = stateRef.current.entities[entityId];
      if (!entity) return { ok: false, message: 'Character not found.' };
      const profile = resolveProfileForTask(llmSettingsRef.current, 'skill_tree_gen');
      if (!isProfileConfigured(profile)) {
        return { ok: false, message: 'Configure an AI profile in Settings → Narrator first.' };
      }
      const ready = ensureEntitySkillTree(entity);
      const baseTree = ready.skillTree!;
      setLlmBusy(true);
      try {
        const prompt = buildSkillTreeGenPrompt(ready, stateRef.current.worldConfig);
        const res = await callLlmChatCompletion({
          profile,
          task: 'skill_tree_gen',
          campaignId: reqCampaignId,
          messages: [
            { role: 'system', content: 'Return strict JSON only for naming a 3x10 RPG skill tree.' },
            { role: 'user', content: prompt },
          ],
          blockBreakdown: [],
          prefixDiffs: [],
          totalEstTokens: Math.ceil(prompt.length / 4),
          hasExplicitCacheBreakpoints: false,
          minMaxTokens: 2200,
        });
        if (isStale()) return { ok: false, message: 'Campaign changed; skill tree update cancelled.' };
        recordInspector(res.inspector);
        if (!res.ok) return { ok: false, message: res.error ?? 'Skill tree generation failed.' };
        const skinned = applyLlmSkillTreeFlavor(baseTree, res.rawText);
        if (!skinned.ok) return { ok: false, message: skinned.error };
        updateLlmSettings((prev) => ({
          ...prev,
          allTimeUsage: addUsageToTotals(prev.allTimeUsage, res.usage),
        }));
        dispatch({ type: 'SET_SKILL_TREE', entityId, tree: skinned.tree });
        return { ok: true, message: `Personalized ${ready.name}'s 3×10 skill tree!` };
      } finally {
        if (!isStale()) setLlmBusy(false);
      }
    },
    [dispatch, recordInspector, updateLlmSettings],
  );

  const generateCompactionDraft = useCallback(
    async (keepRecent: number, mode: 'llm' | 'offline'): Promise<{ ok: boolean; message: string }> => {
      const reqGen = llmGenerationRef.current;
      const reqCampaignId = stateRef.current.campaignId;
      const isStale = () =>
        !mountedRef.current ||
        llmGenerationRef.current !== reqGen ||
        activeCampaignIdRef.current !== reqCampaignId;
      const feedLen = stateRef.current.feed.length;
      const safeKeep = Math.max(2, Math.min(keepRecent, feedLen));
      const removeCount = feedLen - safeKeep;
      if (removeCount <= 0) {
        return { ok: false, message: `Not enough history to compact (have ${feedLen} messages).` };
      }

      const profile = resolveProfileForTask(llmSettingsRef.current, 'compaction');
      if (mode === 'llm' && isProfileConfigured(profile)) {
        setLlmBusy(true);
        try {
          const slice = stateRef.current.feed.slice(0, removeCount);
          const present = stateRef.current.partyIds
            .map((id) => stateRef.current.entities[id])
            .filter((e): e is Entity => Boolean(e && !e.isPlayer));
          const prompt = buildCompactionPrompt({ slice, presentEntities: present });
          const res = await callLlmChatCompletion({
            profile,
            task: 'compaction',
            campaignId: reqCampaignId,
            messages: [
              { role: 'system', content: 'Return strict JSON only for compaction summary and sweep checklist.' },
              { role: 'user', content: prompt },
            ],
            blockBreakdown: [],
            prefixDiffs: [],
            totalEstTokens: Math.ceil(prompt.length / 4),
            hasExplicitCacheBreakpoints: false,
          });
          if (isStale()) return { ok: false, message: 'Campaign changed; compaction cancelled.' };
          recordInspector(res.inspector);
          if (!res.ok) return { ok: false, message: res.error ?? 'Compaction call failed.' };
          const parsed = parseCompactionJson(res.rawText, stateRef.current, removeCount, safeKeep);
          if (!parsed.ok) return { ok: false, message: parsed.error };
          updateLlmSettings((prev) => ({
            ...prev,
            allTimeUsage: addUsageToTotals(prev.allTimeUsage, res.usage),
          }));
          compactionMetaRef.current = { campaignId: reqCampaignId, feedLength: feedLen };
          setCompactionDraft(parsed.draft);
          return { ok: true, message: 'Draft ready — review checklist before saving!' };
        } finally {
          if (!isStale()) setLlmBusy(false);
        }
      }

      const draft = createOfflineCompactionDraft(stateRef.current, removeCount, safeKeep);
      compactionMetaRef.current = { campaignId: reqCampaignId, feedLength: feedLen };
      setCompactionDraft(draft);
      return { ok: true, message: 'Offline draft ready — review & edit before confirming.' };
    },
    [recordInspector, updateLlmSettings],
  );

  const confirmCompaction = useCallback(
    async (draft: CompactionDraft) => {
      const meta = compactionMetaRef.current;
      if (
        !meta ||
        meta.campaignId !== stateRef.current.campaignId ||
        meta.feedLength !== stateRef.current.feed.length
      ) {
        compactionMetaRef.current = null;
        setCompactionDraft(null);
        return;
      }
      await recordRollingSnapshot('Before compaction');
      dispatch({ type: 'APPLY_COMPACTION', draft });
      compactionMetaRef.current = null;
      setCompactionDraft(null);
    },
    [dispatch, recordRollingSnapshot],
  );

  const returnToLanding = useCallback(() => {
    invalidatePendingSaveStatus();
    activeCampaignIdRef.current = null;
    showWelcomeRef.current = true;
    clearTransientCampaignState();
    setActiveCampaignId(null);
    setShowWelcome(true);
    void refreshCampaignList();
  }, [clearTransientCampaignState, invalidatePendingSaveStatus, refreshCampaignList]);

  const createCustomWorld = useCallback(
    async (draft: CustomWorldDraft): Promise<void> => {
      if (!hydratedRef.current) return;
      const transitionId = ++campaignTransitionRef.current;
      const knownIds = new Set(savedCopiesRef.current.map((copy) => copy.campaignId));
      if (activeCampaignIdRef.current) knownIds.add(activeCampaignIdRef.current);

      let timestamp = Date.now();
      let campaignId = `world_${timestamp}`;
      while (knownIds.has(campaignId)) {
        timestamp += 1;
        campaignId = `world_${timestamp}`;
      }

      const next = createCustomWorldState(draft, ACTIVE_RULESET, {
        campaignId,
        seed: timestamp,
      });

      const activeIdWrite = activateCampaign(next);
      upsertCampaignCopy(next);
      await Promise.all([activeIdWrite, writeCampaignState(next)]);
      if (mountedRef.current && transitionId === campaignTransitionRef.current) {
        await refreshCampaignList();
      }
    },
    [activateCampaign, refreshCampaignList, upsertCampaignCopy, writeCampaignState],
  );

  const startCampaign = useCallback(
    async (options: StartCampaignOptions): Promise<void> => {
      const draft = createEmptyWorldDraft();
      draft.worldName = options.campaignName.trim() || 'Untitled World';
      draft.protagonist.name = options.heroName?.trim() || 'Traveler';
      await createCustomWorld(draft);
    },
    [createCustomWorld],
  );

  const switchCampaign = useCallback(
    async (campaignId: string): Promise<void> => {
      if (!hydratedRef.current || !campaignId) return;
      if (activeCampaignIdRef.current === campaignId && !showWelcomeRef.current) {
        await refreshCampaignList();
        return;
      }

      const transitionId = ++campaignTransitionRef.current;
      const previousCampaignId = activeCampaignIdRef.current;
      const previousShowWelcome = showWelcomeRef.current;
      invalidatePendingSaveStatus();
      // Block writes from the outgoing campaign while the new record is loading.
      activeCampaignIdRef.current = null;
      setActiveCampaignId(null);

      await waitForCampaignWrites(campaignId);
      const saved = await loadCampaignState(campaignId);
      if (!mountedRef.current || transitionId !== campaignTransitionRef.current) return;
      const migrated = migrateLoadedCampaign(saved, campaignId);
      if (!migrated) {
        activeCampaignIdRef.current = previousCampaignId;
        showWelcomeRef.current = previousShowWelcome;
        setActiveCampaignId(previousCampaignId);
        setShowWelcome(previousShowWelcome);
        return;
      }

      const activeIdWrite = activateCampaign(migrated);
      await Promise.all([activeIdWrite, writeCampaignState(migrated)]);
      if (mountedRef.current && transitionId === campaignTransitionRef.current) {
        await refreshCampaignList();
      }
    },
    [
      activateCampaign,
      invalidatePendingSaveStatus,
      refreshCampaignList,
      waitForCampaignWrites,
      writeCampaignState,
    ],
  );

  const resetCurrentCampaign = useCallback(async (): Promise<void> => {
    const campaignId = activeCampaignIdRef.current;
    if (!hydratedRef.current || showWelcomeRef.current || !campaignId) return;
    const transitionId = ++campaignTransitionRef.current;
    const current = stateRef.current;
    const startNodeId = current.startNodeId ?? current.dynamicNodes[0]?.id ?? current.currentNodeId;
    const startNode = current.dynamicNodes.find((n) => n.id === startNodeId) ?? current.dynamicNodes[0];

    let next: GameState;
    if ((current.gameMode ?? 'rpg') === 'slice_of_life' && current.lifeSim) {
      const cfg = current.lifeSim.config;
      const player = current.partyIds.map((id) => current.entities[id]).find((e) => e?.isPlayer);
      if (cfg.templateId === 'harborlight') {
        next = buildHarborlightWorldState({
          campaignId,
          rulesetId: ACTIVE_RULESET.id,
          seed: Date.now(),
          protagonistName: player?.name,
          protagonistAge: player?.lifeProfile?.age ?? player?.age ?? 23,
          protagonistPronouns: player?.pronouns,
          protagonistGender: player?.lifeProfile?.genderIdentity,
          protagonistAccentColor: player?.accentColor,
          protagonistPortraitId: current.portraitOverrides?.[player?.id ?? 'pc_protagonist']?.portraitId ?? player?.portraitId,
          protagonistPortraitFit: current.portraitOverrides?.[player?.id ?? 'pc_protagonist']?.fit ?? player?.portraitFit,
          config: cfg,
        });
      } else if (cfg.templateId === 'aoi_hill') {
        next = buildAoiHillWorldState({
          campaignId,
          rulesetId: ACTIVE_RULESET.id,
          campaignName: current.campaignName,
          seed: Date.now(),
          protagonistName: player?.name,
          protagonistAge: player?.lifeProfile?.age ?? 22,
          protagonistPronouns: player?.pronouns,
          config: cfg,
        });
      } else {
        const wc = current.worldConfig;
        const resetNodes = wc?.initialNodes?.length
          ? structuredClone(wc.initialNodes)
          : structuredClone(current.dynamicNodes);
        const resetStartId = wc?.initialStartNode?.id ?? resetNodes[0]?.id ?? startNodeId;
        const resetEntities: Record<string, Entity> = wc?.initialEntities
          ? structuredClone(wc.initialEntities)
          : Object.fromEntries(
              Object.entries(current.entities).map(([id, ent]) => [
                id,
                ent.isPlayer
                  ? structuredClone(ent)
                  : {
                      ...structuredClone(ent),
                      relationship: {
                        bond: 0,
                        tier: 0 as const,
                        ready: false,
                        status: 'unmet' as const,
                        met: false,
                        hangoutsCompleted: 0,
                        dailyBondGain: 0,
                        dailyGiftGiven: false,
                        dailyAdviseDone: false,
                        discoveredTags: [],
                        discoveredMatrix: {},
                        milestones: [],
                      },
                    },
              ]),
            );
        next = {
          ...current,
          rulesetId: current.rulesetId || ACTIVE_RULESET.id,
          turnCount: 0,
          currentNodeId: resetStartId,
          visitedNodeIds: [resetStartId],
          dialogueFlags: [],
          clock: createInitialClock({ day: 1, hour: 8, minute: 0 }),
          currencies: { gold: Math.max(0, Math.floor(wc?.startingCurrency ?? 180)) },
          entities: resetEntities,
          inventory: wc?.initialInventory ? structuredClone(wc.initialInventory) : [],
          shopStock: wc?.initialShopStock ? structuredClone(wc.initialShopStock) : {},
          bounties: [],
          dynamicItems: wc?.initialItems ? structuredClone(wc.initialItems) : structuredClone(current.dynamicItems ?? []),
          dynamicNodes: resetNodes,
          resolvedExitTargets: [],
          ambientNpcState: {},
          combat: null,
          pendingRoll: null,
          lastBattleReport: null,
          chapterSummaries: [],
          campaignUsage: { ...EMPTY_USAGE_TOTALS },
          storyArcs: [],
          storyClocks: [],
          lifeSim: createInitialLifeSimState({ ...DEFAULT_SOL_CONFIG, ...cfg }, Date.now()),
          feed: current.feed.slice(0, 1),
          previousState: null,
        };
      }
    } else if (current.worldConfig || current.worldPackId === 'sandbox_v1') {
      const liveRuleset = getLiveRuleset(current);
      const livePack = getLivePack(current);
      const cfg = current.worldConfig;
      const resetStartNode = cfg?.initialStartNode
        ? {
            ...structuredClone(cfg.initialStartNode),
            ...(current.nodeBackgroundOverrides?.[startNodeId]
              ? { backgroundId: current.nodeBackgroundOverrides[startNodeId] }
              : {}),
          }
        : startNode;
      const resetEntities: Record<string, Entity> = {};
      if (cfg?.initialEntities && Object.keys(cfg.initialEntities).length > 0) {
        for (const [id, rawEnt] of Object.entries(cfg.initialEntities)) {
          const override = current.portraitOverrides[id];
          const cloned = structuredClone(rawEnt);
          resetEntities[id] = recalculateEntityDerived(
            {
              ...cloned,
              ...(override ? { portraitId: override.portraitId, portraitFit: override.fit } : {}),
              cooldowns: {},
              statuses: [],
              downed: false,
              dead: false,
              deathSaves: { successes: 0, failures: 0 },
              memoryNotes: [],
            },
            liveRuleset,
            livePack,
            { fillPools: true },
          );
        }
      } else {
        for (const [id, ent] of Object.entries(current.entities)) {
          resetEntities[id] = recalculateEntityDerived(
            {
              ...ent,
              level: 1,
              xp: 0,
              unspentStatPoints: 0,
              unspentSkillPoints: 1,
              equipment: Object.fromEntries(liveRuleset.equipmentSlots.map((slot) => [slot.key, null])),
              cooldowns: {},
              statuses: [],
              downed: false,
              dead: false,
              deathSaves: { successes: 0, failures: 0 },
              memoryNotes: [],
            },
            liveRuleset,
            livePack,
            { fillPools: true },
          );
        }
      }
      const resetPartyIds =
        cfg?.initialPartyIds && cfg.initialPartyIds.length > 0
          ? cfg.initialPartyIds.filter((id) => Boolean(resetEntities[id]))
          : current.partyIds.filter((id) => Boolean(resetEntities[id]));
      next = {
        ...current,
        turnCount: 0,
        currentNodeId: startNodeId,
        visitedNodeIds: [startNodeId],
        dialogueFlags: [],
        clock: { day: 1, hour: 9, minute: 0, totalMinutes: 540, totalRounds: 0, lastRefreshDay: 1 },
        currencies: { gold: Math.max(0, Math.floor(cfg?.startingCurrency ?? 0)) },
        partyIds: resetPartyIds.length > 0 ? resetPartyIds : current.partyIds,
        benchedCompanionIds: [],
        inventory: [],
        shopStock: {},
        bounties: [],
        dynamicItems: [],
        nodeGatherReadyDay: {},
        nodeChestLooted: {},
        ambientNpcState: {},
        entities: resetEntities,
        combat: null,
        pendingRoll: null,
        lastBattleReport: null,
        chapterSummaries: [],
        campaignUsage: { ...EMPTY_USAGE_TOTALS },
        dynamicNodes: resetStartNode ? [resetStartNode] : current.dynamicNodes.slice(0, 1),
        resolvedExitTargets: [],
        storyArcs: [],
        storyClocks: [],
        storyDirector: {
          pacing: 'balanced',
          proseLength: 'medium',
          dangerLevel: 'standard',
          tensionPhase: 'calm',
          turnsSinceArcBeat: 0,
          turnsSinceEncounter: 0,
          authorNote: '',
          pendingNudge: null,
        },
        feed: current.feed.slice(0, 1),
        previousState: null,
      };
    } else {
      next = createInitialGameState(ACTIVE_RULESET, ACTIVE_WORLD_PACK, {
        campaignId,
        campaignName: current.campaignName,
        seed: Date.now(),
      });
    }
    const activeIdWrite = activateCampaign(next);
    upsertCampaignCopy(next);
    await Promise.all([activeIdWrite, writeCampaignState(next)]);
    if (mountedRef.current && transitionId === campaignTransitionRef.current) {
      await refreshCampaignList();
    }
  }, [activateCampaign, getLivePack, getLiveRuleset, refreshCampaignList, upsertCampaignCopy, writeCampaignState]);

  const deleteCampaign = useCallback(
    async (campaignId: string): Promise<void> => {
      if (!hydratedRef.current || !campaignId) return;
      const deletingActive = activeCampaignIdRef.current === campaignId;
      const previousCampaignId = activeCampaignIdRef.current;
      const previousShowWelcome = showWelcomeRef.current;
      const transitionId = deletingActive
        ? ++campaignTransitionRef.current
        : campaignTransitionRef.current;

      if (deletingActive) {
        invalidatePendingSaveStatus();
        activeCampaignIdRef.current = null;
        showWelcomeRef.current = true;
        clearTransientCampaignState();
        setActiveCampaignId(null);
        setShowWelcome(true);
      }

      // An already-started IndexedDB put cannot be cancelled; let it finish before deleting.
      await waitForCampaignWrites(campaignId);
      const deleted = await deleteCampaignState(campaignId);
      if (!mountedRef.current || transitionId !== campaignTransitionRef.current) return;

      if (!deleted) {
        if (deletingActive) {
          activeCampaignIdRef.current = previousCampaignId;
          showWelcomeRef.current = previousShowWelcome;
          setActiveCampaignId(previousCampaignId);
          setShowWelcome(previousShowWelcome);
        }
        return;
      }

      const copies = await refreshCampaignList();
      if (!mountedRef.current || transitionId !== campaignTransitionRef.current || !deletingActive) {
        return;
      }

      let next: GameState | null = null;
      for (const copy of copies) {
        next = migrateLoadedCampaign(copy.state, copy.campaignId);
        if (next) break;
      }

      if (next) {
        const activeIdWrite = activateCampaign(next);
        await Promise.all([activeIdWrite, writeCampaignState(next)]);
        if (mountedRef.current && transitionId === campaignTransitionRef.current) {
          await refreshCampaignList();
        }
        return;
      }

      invalidatePendingSaveStatus();
      const empty = createCustomWorldState(createEmptyWorldDraft(), ACTIVE_RULESET, {
        campaignId: 'world_placeholder',
      });
      activeCampaignIdRef.current = null;
      showWelcomeRef.current = true;
      stateRef.current = empty;
      clearTransientCampaignState();
      setActiveCampaignId(null);
      setShowWelcome(true);
      setState(empty);
      setSaveStatus('saved');
      await persistActiveCampaignId('');
    },
    [
      activateCampaign,
      clearTransientCampaignState,
      invalidatePendingSaveStatus,
      persistActiveCampaignId,
      refreshCampaignList,
      waitForCampaignWrites,
      writeCampaignState,
    ],
  );

  const exportZipBundle = useCallback(
    async (options: { includeProfiles: boolean; stripApiKeys: boolean }): Promise<string> => {
      const { bytes, filename, portraitCount, backgroundCount } = await buildCampaignExportZip({
        state: stateRef.current,
        ruleset: getLiveRuleset(stateRef.current),
        llmSettings: llmSettingsRef.current,
        includeProfiles: options.includeProfiles,
        stripApiKeys: options.stripApiKeys,
      });
      triggerBrowserZipDownload(bytes, filename);
      const assetParts = [
        `${portraitCount} portrait${portraitCount === 1 ? '' : 's'}`,
        ...(backgroundCount > 0 ? [`${backgroundCount} background${backgroundCount === 1 ? '' : 's'}`] : []),
      ];
      return `Exported ${filename} (${assetParts.join(', ')}${options.includeProfiles ? (options.stripApiKeys ? ', keys stripped' : ', keys included') : ''}).`;
    },
    [],
  );

  const importZipBundle = useCallback(
    async (file: File): Promise<{ ok: boolean; message: string }> => {
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const res = await importCampaignFromZipBytes(bytes, llmSettingsRef.current.profiles, {
          expectedRulesetId: ACTIVE_RULESET.id,
        });
        await recordRollingSnapshot('Before zip import');
        if (!mountedRef.current) return { ok: false, message: 'Zip import cancelled.' };

        const transitionId = ++campaignTransitionRef.current;
        let imported = migrateGameState(res.state);
        const knownIds = new Set(savedCopiesRef.current.map((copy) => copy.campaignId));
        if (activeCampaignIdRef.current) knownIds.add(activeCampaignIdRef.current);
        let collided = false;
        if (knownIds.has(imported.campaignId)) {
          collided = true;
          let stamp = Date.now();
          let nextId = `${imported.campaignId}_imp_${stamp}`;
          while (knownIds.has(nextId)) {
            stamp += 1;
            nextId = `${imported.campaignId}_imp_${stamp}`;
          }
          imported = {
            ...imported,
            campaignId: nextId,
            campaignName: imported.campaignName.includes('(Imported)')
              ? imported.campaignName
              : `${imported.campaignName} (Imported)`,
          };
        }

        const activeIdWrite = activateCampaign(imported);
        upsertCampaignCopy(imported);
        if (res.importedProfiles) {
          updateLlmSettings((prev) => {
            const merged = new Map(prev.profiles.map((p) => [p.id, p]));
            for (const incoming of res.importedProfiles!) {
              const existing = merged.get(incoming.id);
              merged.set(incoming.id, {
                ...incoming,
                apiKey: incoming.apiKey || existing?.apiKey || '',
              });
            }
            return {
              ...prev,
              profiles: Array.from(merged.values()),
            };
          });
        }
        await Promise.all([activeIdWrite, writeCampaignState(imported)]);
        if (mountedRef.current && transitionId === campaignTransitionRef.current) {
          await refreshBackups();
        }
        const assetParts = [
          `${res.importedPortraits} portrait${res.importedPortraits === 1 ? '' : 's'}`,
          ...(res.importedBackgrounds > 0
            ? [`${res.importedBackgrounds} background${res.importedBackgrounds === 1 ? '' : 's'}`]
            : []),
        ];
        return {
          ok: true,
          message: `Imported "${imported.campaignName}"${collided ? ' as a new copy' : ''} (${assetParts.join(', ')}${res.importedProfiles ? ', profiles merged' : ''}).`,
        };
      } catch (err) {
        return { ok: false, message: err instanceof Error ? err.message : 'Zip import failed.' };
      }
    },
    [
      activateCampaign,
      recordRollingSnapshot,
      refreshBackups,
      updateLlmSettings,
      upsertCampaignCopy,
      writeCampaignState,
    ],
  );

  const saveManualCopy = useCallback(
    async (label?: string): Promise<string> => {
      const copyId = `copy_${Date.now()}`;
      const copyState: GameState = {
        ...stateRef.current,
        campaignId: copyId,
        campaignName: label?.trim() || `${stateRef.current.campaignName} (D${stateRef.current.clock.day} Copy)`,
      };
      const saved = await writeCampaignState(copyState, false);
      await refreshBackups();
      return saved
        ? `Saved manual copy "${copyState.campaignName}".`
        : `Could not save manual copy "${copyState.campaignName}".`;
    },
    [refreshBackups, writeCampaignState],
  );

  const restoreBackupSnapshot = useCallback(
    (snap: GameState | AutoBackupEntry['state']) => {
      const campaignId = activeCampaignIdRef.current;
      if (!campaignId || showWelcomeRef.current) return;
      const next: GameState = {
        ...migrateGameState({ ...snap, previousState: null } as GameState),
        campaignId,
      };
      dispatch({ type: 'IMPORT_CAMPAIGN_STATE', imported: next });
    },
    [dispatch],
  );

  const regenerateLastTurn = useCallback(() => {
    if (sendTurnInFlightRef.current) return;
    const profile = resolveProfileForTask(llmSettingsRef.current, 'main_rp');
    if (!isProfileConfigured(profile)) return;
    const cur = stateRef.current;
    const player = cur.partyIds.map((id) => cur.entities[id]).find((e) => e?.isPlayer);
    const lastPlayerIdx = cur.feed.map((f) => f.speaker?.id === player?.id).lastIndexOf(true);
    if (lastPlayerIdx < 0) return;
    const lastPlayer = cur.feed[lastPlayerIdx];
    const hasReplyAfter = cur.feed
      .slice(lastPlayerIdx + 1)
      .some((e) => (e.kind === 'speech' || e.kind === 'narration') && e.speaker?.id !== player?.id);
    if (!hasReplyAfter) return;
    // Keep the prior reply entry intact so APPLY_LLM_TURN appends a swipe alternative,
    // while slicing the prompt feed to lastPlayerIdx + 1 so the model writes a fresh take.
    void sendLlmTurn(lastPlayer.text, 'all', {
      skipPlayerEcho: true,
      asSwipeAlternative: true,
      promptFeedEnd: lastPlayerIdx + 1,
    });
  }, [sendLlmTurn]);

  const continueLastTurn = useCallback(() => {
    if (sendTurnInFlightRef.current) return;
    void sendLlmTurn('Continue the current scene seamlessly from the last beat.', 'all', {
      skipPlayerEcho: true,
    });
  }, [sendLlmTurn]);

  const sendPhoneAiReply = useCallback(
    async (entityId: string, text: string): Promise<void> => {
      const cleaned = text.trim();
      if (!cleaned) return;
      const cur = stateRef.current;
      const npc = cur.entities[entityId];
      if (!npc || npc.isPlayer || npc.relationship?.archived || cur.gameMode !== 'slice_of_life' || !cur.lifeSim) return;

      const reqGen = llmGenerationRef.current;
      const reqCampaignId = cur.campaignId;
      const isStale = () =>
        !mountedRef.current ||
        llmGenerationRef.current !== reqGen ||
        activeCampaignIdRef.current !== reqCampaignId;

      const profile = resolveProfileForTask(llmSettingsRef.current, 'main_rp');
      if (!isProfileConfigured(profile)) {
        dispatch({
          type: 'SOL_APPEND_PHONE_AI_REPLY',
          entityId,
          playerText: cleaned,
          npcReply: `Got your text — talk more soon! (Connect an AI Narrator for live replies.)`,
        });
        return;
      }

      const thread = cur.lifeSim.phone?.threads[entityId];
      const recentMsgs = (thread?.messages ?? []).slice(-8).map((m) => `${m.sender === 'player' ? 'Player' : npc.name}: ${m.text}`).join('\n');
      if (!sendTurnInFlightRef.current) setLlmBusy(true);
      try {
        // Isolated request: never reads or mutates StoryFeed prompt-cache prefix!
        const res = await callLlmChatCompletion({
          profile,
          task: 'main_rp',
          campaignId: `${cur.campaignId}_phone_${entityId}`,
          strictIsolated: true,
          messages: [
            {
              role: 'system',
              content: `Reply as ${npc.name} (${npc.pronouns ?? 'they/them'}, age ${npc.lifeProfile?.age ?? 24}) sending ONE short casual text message (1–2 sentences plain text, no JSON, no stage directions). Voice: ${npc.voice ?? npc.blurb}.`,
            },
            {
              role: 'user',
              content: `${recentMsgs ? `Recent chat:\n${recentMsgs}\n\n` : ''}Player text: ${cleaned}`,
            },
          ],
          blockBreakdown: [],
          prefixDiffs: [],
          totalEstTokens: 160,
          hasExplicitCacheBreakpoints: false,
          minMaxTokens: 120,
        });
        if (isStale()) return;
        recordInspector(res.inspector);
        if (res.ok) {
          updateLlmSettings((prev) => ({
            ...prev,
            allTimeUsage: addUsageToTotals(prev.allTimeUsage, res.usage),
          }));
        }
        const replyText = res.ok && res.rawText.trim()
          ? res.rawText.replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/<think>[\s\S]*$/gi, '').trim().slice(0, 280)
          : 'Saw this — let’s catch up in person soon!';
        dispatch({
          type: 'SOL_APPEND_PHONE_AI_REPLY',
          entityId,
          playerText: cleaned,
          npcReply: replyText || 'Saw this — let’s catch up in person soon!',
        });
      } catch {
        if (isStale()) return;
        dispatch({
          type: 'SOL_APPEND_PHONE_AI_REPLY',
          entityId,
          playerText: cleaned,
          npcReply: 'Signal dropped — catch you in person soon!',
        });
      } finally {
        if (!isStale() && !sendTurnInFlightRef.current) setLlmBusy(false);
      }
    },
    [dispatch, recordInspector],
  );

  const narrateBattleAftermath = useCallback(() => {
    const report = stateRef.current.lastBattleReport;
    if (!report) return;
    const prompt = `[POST-BATTLE REPORT — narrate the immediate aftermath concisely, stay in character, do NOT re-run combat] Outcome: ${report.outcome.toUpperCase()} | Encounter: ${report.encounterLabel} | Location: ${report.nodeName} | Rounds: ${report.rounds} | Enemies: ${report.enemiesFaced.join(', ')} | Defeated: ${report.defeatedEnemies.join(', ') || 'none'} | XP: +${report.xpGained} | Gold: +${report.goldGained}${report.lootNames.length ? ` | Loot: ${report.lootNames.join(', ')}` : ''}${report.downedAllies.length ? ` | Downed allies: ${report.downedAllies.join(', ')}` : ''}.`;
    void sendLlmTurn(prompt, 'all', { skipPlayerEcho: true }).then((ok) => {
      if (ok) dispatch({ type: 'CLEAR_BATTLE_REPORT' });
    });
  }, [dispatch, sendLlmTurn]);

  const isPlayingAnim =
    Boolean(
      activeEvent &&
        activeEvent.type !== 'victory' &&
        activeEvent.type !== 'defeat' &&
        activeEvent.type !== 'yield',
    ) || animQueue.length > 0;

  const hasEndBanner = Boolean(
    activeEvent?.type === 'victory' ||
      activeEvent?.type === 'defeat' ||
      activeEvent?.type === 'yield',
  );

  return {
    state,
    hydrated,
    showWelcome,
    activeCampaignId,
    saveStatus,
    ruleset: activeRuleset,
    pack: activePack,
    dispatch,
    resolvePendingRoll,
    activeEvent,
    isPlayingAnim,
    hasEndBanner,
    lastEnemies,
    lastTurnOrder,
    skipAnimations,
    dismissEndBanner,
    narrateBattleAftermath,
    llmSettings,
    updateLlmSettings,
    resetAllTimeUsage,
    inspectorLogs,
    clearInspectorLogs,
    llmBusy,
    llmFailure,
    setLlmFailure,
    sendLlmTurn,
    retryFailedLlmTurn,
    regenerateLastTurn,
    continueLastTurn,
    sendPhoneAiReply,
    applyRawEditedLlmTurn,
    testLlmProfile,
    runWorldBuilderAi,
    runProtagonistAssistAi,
    pendingExpansion,
    setPendingExpansion,
    requestOrExpandExit,
    expandUnchartedExit,
    advanceStoryArc,
    generateArcHook,
    generateLocalContracts,
    recruitCompanion,
    personalizeSkillTreeAi,
    compactionDraft,
    setCompactionDraft,
    generateCompactionDraft,
    confirmCompaction,
    exportZipBundle,
    importZipBundle,
    rollingBackups,
    campaigns: savedCopies,
    savedCopies,
    returnToLanding,
    createCustomWorld,
    startCampaign,
    switchCampaign,
    deleteCampaign,
    resetCurrentCampaign,
    saveManualCopy,
    restoreBackupSnapshot,
    refreshBackups,
  };
}
