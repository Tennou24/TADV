import { useCallback, useEffect, useRef, useState } from 'react';
import { createDefaultLlmSettings, resolveProfileForTask } from '../data/llmDefaults';
import rawRuleset from '../data/mmorpg-ruleset.json';
import rawWorldPack from '../data/mmorpg-world-pack.json';
import {
  buildCacheFirstMessages,
  buildCampaignExportZip,
  buildCompactionPrompt,
  buildDirectorBeatPrompt,
  buildNpcSheetGenPrompt,
  buildRecruitedCompanionEntity,
  buildWorldExpansionPrompt,
  callLlmChatCompletion,
  createInitialGameState,
  createOfflineCompactionDraft,
  createOfflineDirectorBeat,
  createOfflineExpandedNode,
  dispatchGameActionWithEvents,
  findWorldNode,
  formatUsagePill,
  GameAction,
  importCampaignFromZipBytes,
  migrateGameState,
  parseCompactionJson,
  parseDirectorBeatJson,
  parseExpandedNodeJson,
  repairAndValidateTurnEnvelope,
  stripPrevious,
  triggerBrowserZipDownload,
} from '../engine';
import { hapticAlert, hapticRoll, hapticTap } from '../platform/haptics';
import {
  AutoBackupEntry,
  CombatAnimEvent,
  Entity,
  GameState,
  NodeExit,
  PendingRollRequest,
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
  listSavedCampaignCopies,
  loadCampaignState,
  saveCampaignState,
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

const DEFAULT_CAMPAIGN_ID = 'camp_oakhaven_1';

function getEventDurationMs(event: CombatAnimEvent, fastForward: boolean): number {
  if (event.type === 'victory' || event.type === 'defeat') return 0;
  if (fastForward) {
    if (event.crit) return 340;
    if (event.type === 'attack' || event.type === 'skill') return 260;
    if (event.type === 'encounter_start') return 240;
    return 200;
  }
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
    createInitialGameState(ACTIVE_RULESET, ACTIVE_WORLD_PACK, { campaignId: DEFAULT_CAMPAIGN_ID }),
  );
  const stateRef = useRef<GameState>(state);
  stateRef.current = state;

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
  const [hydrated, setHydrated] = useState(false);

  // Transient JRPG combat animation queue (never persisted to IndexedDB)
  const [animQueue, setAnimQueue] = useState<CombatAnimEvent[]>([]);
  const [activeEvent, setActiveEvent] = useState<CombatAnimEvent | null>(null);
  const [lastEnemies, setLastEnemies] = useState<Record<string, Entity>>({});
  const [lastTurnOrder, setLastTurnOrder] = useState<
    { entityId: string; band: 'Melee' | 'Close' | 'Far'; team: 'party' | 'enemy' }[]
  >([]);

  // Hydrate saved state, global LLM settings, and inspector logs from IndexedDB
  useEffect(() => {
    let active = true;
    Promise.all([
      loadCampaignState(DEFAULT_CAMPAIGN_ID),
      loadLlmSettings(),
      loadInspectorLogs(),
      loadRollingBackups(),
      listSavedCampaignCopies(),
    ]).then(([saved, loadedLlm, loadedLogs, loadedBackups, loadedCopies]) => {
      if (!active) return;
      if (saved && saved.rulesetId === ACTIVE_RULESET.id && saved.version === 1) {
        const migrated = migrateGameState(saved);
        stateRef.current = migrated;
        setState(migrated);
        if (migrated.combat) {
          setLastEnemies(migrated.combat.enemies);
          setLastTurnOrder(migrated.combat.turnOrder);
        }
      }
      llmSettingsRef.current = loadedLlm;
      setLlmSettings(loadedLlm);
      inspectorLogsRef.current = loadedLogs;
      setInspectorLogs(loadedLogs);
      setRollingBackups(loadedBackups);
      setSavedCopies(loadedCopies);
      setHydrated(true);
    });
    return () => {
      active = false;
    };
  }, []);

  // Persist committed campaign state
  useEffect(() => {
    if (!hydrated) return;
    void saveCampaignState(state);
  }, [state, hydrated]);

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
      if (activeEvent.type === 'victory' || activeEvent.type === 'defeat') return;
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
      if (next.crit && (next.type === 'attack' || next.type === 'skill')) {
        void hapticAlert('warning');
      } else if (next.type === 'attack' && next.hit) {
        void hapticRoll();
      } else if (next.type === 'victory') {
        void hapticAlert('success');
      } else if (next.type === 'defeat') {
        void hapticAlert('error');
      }
    }
  }, [activeEvent, animQueue, state.autoRoll]);

  const skipAnimations = useCallback(() => {
    const ending = [activeEvent, ...animQueue].find(
      (ev) => ev?.type === 'victory' || ev?.type === 'defeat',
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
      ACTIVE_RULESET,
      ACTIVE_WORLD_PACK,
    );

    if (next.combat) {
      setLastEnemies(next.combat.enemies);
      setLastTurnOrder(next.combat.turnOrder);
    } else if (prev.combat) {
      setLastEnemies(prev.combat.enemies);
      setLastTurnOrder(prev.combat.turnOrder);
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
  }, []);

  const sendLlmTurn = useCallback(
    async (
      userMessage: string,
      targetId: string,
      options?: { rollResultText?: string; skipPlayerEcho?: boolean },
    ) => {
      const cleaned = userMessage.trim();
      if (!cleaned && !options?.rollResultText) return;

      const settings = llmSettingsRef.current;
      const mainProfile = resolveProfileForTask(settings, 'main_rp');

      // Fall back cleanly to offline speech bubble if no provider is configured
      if (!isProfileConfigured(mainProfile)) {
        if (!options?.skipPlayerEcho && cleaned) {
          dispatch({ type: 'SEND_FREEFORM_MESSAGE', text: cleaned, targetId });
        }
        return;
      }

      setLlmFailure(null);
      if (!options?.skipPlayerEcho && cleaned) {
        dispatch({ type: 'SEND_FREEFORM_MESSAGE', text: cleaned, targetId });
      }

      setLlmBusy(true);
      try {
        let parsedOpsSummary: string | undefined;

        // Optional Dedicated Fast Parser First (Parser -> Engine -> Narrator)
        if (settings.dedicatedFastParserFirst && !options?.rollResultText) {
          const parserProfile = resolveProfileForTask(settings, 'intent_parser');
          const prevParserBlocks = inspectorLogsRef.current.find((r) => r.task === 'intent_parser')?.blockBreakdown;
          const parserPrompt = buildCacheFirstMessages({
            task: 'intent_parser',
            state: stateRef.current,
            ruleset: ACTIVE_RULESET,
            pack: ACTIVE_WORLD_PACK,
            settings,
            profile: parserProfile,
            userMessage: cleaned,
            targetId,
            previousBlocks: prevParserBlocks,
          });
          const parserRes = await callLlmChatCompletion({
            profile: parserProfile,
            task: 'intent_parser',
            campaignId: stateRef.current.campaignId,
            ...parserPrompt,
          });
          recordInspector(parserRes.inspector);
          if (parserRes.ok) {
            updateLlmSettings((prev) => ({
              ...prev,
              allTimeUsage: addUsageToTotals(prev.allTimeUsage, parserRes.usage),
            }));
            const pVal = repairAndValidateTurnEnvelope(parserRes.rawText);
            if (pVal.ok && pVal.envelope.engine_ops.length > 0) {
              parsedOpsSummary = pVal.envelope.engine_ops.map((o) => o.op).join(', ');
              dispatch({
                type: 'APPLY_LLM_TURN',
                envelope: { ...pVal.envelope, segments: [] },
                usage: parserRes.usage,
              });
            }
          }
        }

        const prevMainBlocks = inspectorLogsRef.current.find((r) => r.task === 'main_rp')?.blockBreakdown;
        const mainPrompt = buildCacheFirstMessages({
          task: 'main_rp',
          state: stateRef.current,
          ruleset: ACTIVE_RULESET,
          pack: ACTIVE_WORLD_PACK,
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
          campaignId: stateRef.current.campaignId,
          ...mainPrompt,
        });

        if (!res.ok) {
          recordInspector(res.inspector);
          setLlmFailure({
            id: `fail_${Date.now()}`,
            userMessage: cleaned,
            targetId,
            rawOutput: res.rawText,
            errorMessage: res.error ?? 'Request failed.',
            inspectorId: res.inspector.id,
          });
          return;
        }

        const validated = repairAndValidateTurnEnvelope(res.rawText);
        if (!validated.ok) {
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
          return;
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
                ruleset: ACTIVE_RULESET,
                pack: ACTIVE_WORLD_PACK,
                settings,
                profile: mainProfile,
                userMessage: `React ONLY in character as ${seg.speaker ?? seg.speakerId} to this beat: "${seg.text}" (Player said: "${cleaned}"). Return 1 speech segment only.`,
                targetId: seg.speakerId,
                strictSingleEntityId: seg.speakerId,
              });
              const isoRes = await callLlmChatCompletion({
                profile: mainProfile,
                task: 'main_rp',
                campaignId: stateRef.current.campaignId,
                ...isoPrompt,
              });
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

        // If the model requests a dice check, pause resolution and show interactive Tap-to-Roll Card!
        if (finalEnvelope.roll_request && !options?.rollResultText) {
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
            });
            dispatch({ type: 'SET_PENDING_LLM_ROLL', request: pending });
            return;
          }
        }

        dispatch({
          type: 'APPLY_LLM_TURN',
          envelope: finalEnvelope,
          usage: res.usage,
          usagePill: formatUsagePill(res.usage),
          inspectorId: doneInspector.id,
        });
      } finally {
        setLlmBusy(false);
      }
    },
    [dispatch, recordInspector, updateLlmSettings],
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
      return { ok: true, message: `Connected! ${formatUsagePill(res.usage)}` };
    },
    [recordInspector],
  );

  const refreshBackups = useCallback(async () => {
    const [rb, copies] = await Promise.all([loadRollingBackups(), listSavedCampaignCopies()]);
    setRollingBackups(rb);
    setSavedCopies(copies);
  }, []);

  const recordRollingSnapshot = useCallback(
    async (label: string, sourceState?: GameState) => {
      if (!llmSettingsRef.current.rollingAutoBackupEnabled) return;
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
      setRollingBackups(updated);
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
      const fromNode = findWorldNode(ACTIVE_WORLD_PACK, stateRef.current, pending.fromNodeId);
      if (!fromNode) return { ok: false, message: 'Origin room not found.' };

      const profile = resolveProfileForTask(llmSettingsRef.current, 'world_expansion');
      let expandedNode;
      if (mode === 'llm' && isProfileConfigured(profile)) {
        setLlmBusy(true);
        try {
          const prompt = buildWorldExpansionPrompt({
            fromNode,
            targetNodeId: pending.toNodeId,
            exitLabel: pending.label,
            rumorHook: pending.rumorHook,
            pack: ACTIVE_WORLD_PACK,
          });
          const res = await callLlmChatCompletion({
            profile,
            task: 'world_expansion',
            campaignId: stateRef.current.campaignId,
            messages: [
              { role: 'system', content: 'Return strict JSON only. Do not include markdown outside JSON.' },
              { role: 'user', content: prompt },
            ],
            blockBreakdown: [],
            prefixDiffs: [],
            totalEstTokens: Math.ceil(prompt.length / 4),
            hasExplicitCacheBreakpoints: false, // Never trigger cache writes on rare one-shot call
          });
          recordInspector(res.inspector);
          if (!res.ok) return { ok: false, message: res.error ?? 'Expansion call failed.' };
          const parsed = parseExpandedNodeJson(res.rawText, {
            fromNode,
            targetNodeId: pending.toNodeId,
            exitLabel: pending.label,
            pack: ACTIVE_WORLD_PACK,
          });
          if (!parsed.ok) return { ok: false, message: parsed.error };
          expandedNode = parsed.node;
          updateLlmSettings((prev) => ({
            ...prev,
            allTimeUsage: addUsageToTotals(prev.allTimeUsage, res.usage),
          }));
        } finally {
          setLlmBusy(false);
        }
      } else {
        expandedNode = createOfflineExpandedNode({
          fromNode,
          targetNodeId: pending.toNodeId,
          exitLabel: pending.label,
          rumorHook: pending.rumorHook,
          pack: ACTIVE_WORLD_PACK,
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
    [dispatch, pendingExpansion, recordInspector, recordRollingSnapshot, updateLlmSettings],
  );

  const advanceStoryArc = useCallback(
    async (arc: StoryArc, resolutionText: string, mode: 'llm' | 'offline'): Promise<{ ok: boolean; message: string }> => {
      const profile = resolveProfileForTask(llmSettingsRef.current, 'director_beat');
      if (mode === 'llm' && isProfileConfigured(profile)) {
        setLlmBusy(true);
        try {
          const prompt = buildDirectorBeatPrompt(arc, resolutionText);
          const res = await callLlmChatCompletion({
            profile,
            task: 'director_beat',
            campaignId: stateRef.current.campaignId,
            messages: [
              { role: 'system', content: 'You are the Story Arc Director. Return strict JSON only.' },
              { role: 'user', content: prompt },
            ],
            blockBreakdown: [],
            prefixDiffs: [],
            totalEstTokens: Math.ceil(prompt.length / 4),
            hasExplicitCacheBreakpoints: false,
          });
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
          setLlmBusy(false);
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

  const recruitCompanion = useCallback(
    async (params: {
      name: string;
      role: Role;
      concept: string;
      addToParty: boolean;
      mode: 'llm' | 'offline';
    }): Promise<{ ok: boolean; message: string }> => {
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
          const res = await callLlmChatCompletion({
            profile,
            task: 'npc_sheet_gen',
            campaignId: stateRef.current.campaignId,
            messages: [
              { role: 'system', content: 'Generate one RPG companion sheet in strict JSON only.' },
              { role: 'user', content: prompt },
            ],
            blockBreakdown: [],
            prefixDiffs: [],
            totalEstTokens: Math.ceil(prompt.length / 4),
            hasExplicitCacheBreakpoints: false,
          });
          recordInspector(res.inspector);
          if (!res.ok) return { ok: false, message: res.error ?? 'NPC Sheet Gen failed.' };
          rawJson = res.rawText;
          updateLlmSettings((prev) => ({
            ...prev,
            allTimeUsage: addUsageToTotals(prev.allTimeUsage, res.usage),
          }));
        } finally {
          setLlmBusy(false);
        }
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
        ruleset: ACTIVE_RULESET,
        pack: ACTIVE_WORLD_PACK,
        level: player?.level ?? 1,
        currentNodeId: stateRef.current.currentNodeId,
      });

      dispatch({ type: 'RECRUIT_COMPANION', entity, addToParty: params.addToParty });
      return { ok: true, message: `Recruited ${entity.name} (${entity.role})!` };
    },
    [dispatch, recordInspector, updateLlmSettings],
  );

  const generateCompactionDraft = useCallback(
    async (keepRecent: number, mode: 'llm' | 'offline'): Promise<{ ok: boolean; message: string }> => {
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
            campaignId: stateRef.current.campaignId,
            messages: [
              { role: 'system', content: 'Return strict JSON only for compaction summary and sweep checklist.' },
              { role: 'user', content: prompt },
            ],
            blockBreakdown: [],
            prefixDiffs: [],
            totalEstTokens: Math.ceil(prompt.length / 4),
            hasExplicitCacheBreakpoints: false,
          });
          recordInspector(res.inspector);
          if (!res.ok) return { ok: false, message: res.error ?? 'Compaction call failed.' };
          const parsed = parseCompactionJson(res.rawText, stateRef.current, removeCount, safeKeep);
          if (!parsed.ok) return { ok: false, message: parsed.error };
          updateLlmSettings((prev) => ({
            ...prev,
            allTimeUsage: addUsageToTotals(prev.allTimeUsage, res.usage),
          }));
          setCompactionDraft(parsed.draft);
          return { ok: true, message: 'Draft ready — review checklist before saving!' };
        } finally {
          setLlmBusy(false);
        }
      }

      const draft = createOfflineCompactionDraft(stateRef.current, removeCount, safeKeep);
      setCompactionDraft(draft);
      return { ok: true, message: 'Offline draft ready — review & edit before confirming.' };
    },
    [recordInspector, updateLlmSettings],
  );

  const confirmCompaction = useCallback(
    async (draft: CompactionDraft) => {
      await recordRollingSnapshot('Before compaction');
      dispatch({ type: 'APPLY_COMPACTION', draft });
      setCompactionDraft(null);
    },
    [dispatch, recordRollingSnapshot],
  );

  const exportZipBundle = useCallback(
    async (options: { includeProfiles: boolean; stripApiKeys: boolean }): Promise<string> => {
      const { bytes, filename, portraitCount } = await buildCampaignExportZip({
        state: stateRef.current,
        ruleset: ACTIVE_RULESET,
        llmSettings: llmSettingsRef.current,
        includeProfiles: options.includeProfiles,
        stripApiKeys: options.stripApiKeys,
      });
      triggerBrowserZipDownload(bytes, filename);
      return `Exported ${filename} (${portraitCount} portrait${portraitCount === 1 ? '' : 's'}${options.includeProfiles ? (options.stripApiKeys ? ', keys stripped' : ', keys included') : ''}).`;
    },
    [],
  );

  const importZipBundle = useCallback(
    async (file: File): Promise<{ ok: boolean; message: string }> => {
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const res = await importCampaignFromZipBytes(bytes, llmSettingsRef.current.profiles);
        await recordRollingSnapshot('Before zip import');
        dispatch({ type: 'IMPORT_CAMPAIGN_STATE', imported: res.state });
        if (res.importedProfiles) {
          updateLlmSettings((prev) => ({
            ...prev,
            profiles: res.importedProfiles!,
          }));
        }
        await refreshBackups();
        return {
          ok: true,
          message: `Imported "${res.state.campaignName}" (${res.importedPortraits} portrait${res.importedPortraits === 1 ? '' : 's'}${res.importedProfiles ? ', profiles restored' : ''}).`,
        };
      } catch (err) {
        return { ok: false, message: err instanceof Error ? err.message : 'Zip import failed.' };
      }
    },
    [dispatch, recordRollingSnapshot, refreshBackups, updateLlmSettings],
  );

  const saveManualCopy = useCallback(
    async (label?: string): Promise<string> => {
      const copyId = `copy_${Date.now()}`;
      const copyState: GameState = {
        ...stateRef.current,
        campaignId: copyId,
        campaignName: label?.trim() || `${stateRef.current.campaignName} (D${stateRef.current.clock.day} Copy)`,
      };
      await saveCampaignState(copyState);
      await refreshBackups();
      return `Saved manual copy "${copyState.campaignName}".`;
    },
    [refreshBackups],
  );

  const restoreBackupSnapshot = useCallback(
    (snap: GameState | AutoBackupEntry['state']) => {
      const next: GameState = {
        ...migrateGameState({ ...snap, previousState: null } as GameState),
        campaignId: DEFAULT_CAMPAIGN_ID,
      };
      dispatch({ type: 'IMPORT_CAMPAIGN_STATE', imported: next });
    },
    [dispatch],
  );

  const isPlayingAnim =
    Boolean(activeEvent && activeEvent.type !== 'victory' && activeEvent.type !== 'defeat') ||
    animQueue.length > 0;

  const hasEndBanner = Boolean(
    activeEvent?.type === 'victory' || activeEvent?.type === 'defeat',
  );

  return {
    state,
    hydrated,
    ruleset: ACTIVE_RULESET,
    pack: ACTIVE_WORLD_PACK,
    dispatch,
    resolvePendingRoll,
    activeEvent,
    isPlayingAnim,
    hasEndBanner,
    lastEnemies,
    lastTurnOrder,
    skipAnimations,
    dismissEndBanner,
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
    applyRawEditedLlmTurn,
    testLlmProfile,
    pendingExpansion,
    setPendingExpansion,
    requestOrExpandExit,
    expandUnchartedExit,
    advanceStoryArc,
    recruitCompanion,
    compactionDraft,
    setCompactionDraft,
    generateCompactionDraft,
    confirmCompaction,
    exportZipBundle,
    importZipBundle,
    rollingBackups,
    savedCopies,
    saveManualCopy,
    restoreBackupSnapshot,
    refreshBackups,
  };
}
