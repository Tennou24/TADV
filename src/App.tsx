import { useCallback, useEffect, useMemo, useState } from 'react';
import { App as CapacitorApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { BackgroundPickerModal, BackgroundTargetInfo } from './components/BackgroundPickerModal';
import { BattleStage } from './components/BattleStage';
import { CampaignManager, LandingScreen, LoadingScreen } from './components/campaign/CampaignScreens';
import { hasSavedWorldDraft, WorldCreationStudio } from './components/campaign/WorldCreationStudio';
import { CompactionModal } from './components/CompactionModal';
import { CombatActionBar } from './components/composer/CombatActionBar';
import { ContextActions } from './components/composer/ContextActions';
import { RpComposer } from './components/composer/RpComposer';
import { EncounterBar } from './components/combat/EncounterBar';
import { StoryFeed } from './components/feed/StoryFeed';
import './components/life/solTheme.css';
import { AdviseModal, AffectionToast, AffectionToastData } from './components/life/AdviseModal';
import { DateModal } from './components/life/DateModal';
import { EventChoiceModal } from './components/life/EventChoiceModal';
import { ExplicitCommandTray } from './components/life/ExplicitCommandTray';
import { ConversationDeck } from './components/life/minigames/ConversationDeck';
import { OrderBuilder } from './components/life/minigames/OrderBuilder';
import { RhythmRingTap } from './components/life/minigames/RhythmRingTap';
import { ShelfMatch } from './components/life/minigames/ShelfMatch';
import { PhoneModal } from './components/life/PhoneModal';
import { ScenePulseStrip } from './components/life/ScenePulseStrip';
import { SoLHeader, SoLPolaroidStrip } from './components/life/SoLHeaderExtras';
import { getSolWorldEvents, getSolWorldJobs } from './data/solTemplates';
import { MinigameId } from './types/lifeSim';
import { BottomNav } from './components/layout/BottomNav';
import { GameHeader } from './components/layout/GameHeader';
import { PartyStrip } from './components/layout/PartyStrip';
import { AmbientNpcDialog, DefeatBanner, ExpansionDialog, LlmFailureCard } from './components/overlays/GameOverlays';
import { DrawerSheet, DrawerTab, SettingsSection } from './components/panels/DrawerSheet';
import { PortraitTargetInfo, PortraitUploader } from './components/PortraitUploader';
import { RequestInspectorModal } from './components/RequestInspectorModal';
import { RollCard } from './components/RollCard';
import { resolveProfileForTask } from './data/llmDefaults';
import {
  CodexDraftInput,
  estimateContextTokens,
  findWorldNode,
  getAllWorldNodes,
  getCurrentTurnEntityId,
  getAvailableEventsAtCurrentVenue,
  getNpcsAtVenue,
  getUnreadThreadCount,
  isExitCharted,
  isPlayerTurn,
} from './engine';
import { isProfileConfigured, useGameStore } from './store/useGameStore';
import { Entity, FeedEntry, NodeExit } from './types/game';
import { RequestInspectorRecord } from './types/llm';

interface InspectedAmbient {
  id: string;
  name: string;
  blurb: string;
}

type TextScale = 'small' | 'normal' | 'large';

function initialTextScale(): TextScale {
  try {
    const saved = localStorage.getItem('tadv_text_scale');
    return saved === 'small' || saved === 'large' ? saved : 'normal';
  } catch {
    return 'normal';
  }
}

function initialReduceMotion(): boolean {
  try {
    const saved = localStorage.getItem('tadv_reduce_motion');
    if (saved !== null) return saved === 'true';
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

export function App() {
  const {
    state,
    hydrated,
    showWelcome,
    saveStatus,
    ruleset,
    pack,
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
    savedCopies,
    saveManualCopy,
    restoreBackupSnapshot,
    returnToLanding,
    createCustomWorld,
    switchCampaign,
    deleteCampaign,
    resetCurrentCampaign,
  } = useGameStore();

  const [studioMode, setStudioMode] = useState<'new' | 'resume' | null>(null);
  const [drawer, setDrawer] = useState<DrawerTab>(null);
  const [settingsSection, setSettingsSection] = useState<SettingsSection>('general');
  const [campaignOpen, setCampaignOpen] = useState(false);
  const [inspectedRecord, setInspectedRecord] = useState<RequestInspectorRecord | null>(null);
  const [expansionMsg, setExpansionMsg] = useState<string | null>(null);
  const [selectedTargetId, setSelectedTargetId] = useState<string | null>(null);
  const [selectedAllyId, setSelectedAllyId] = useState<string | null>(null);
  const [chatTargetId, setChatTargetId] = useState('all');
  const [portraitTarget, setPortraitTarget] = useState<PortraitTargetInfo | null>(null);
  const [bgTarget, setBgTarget] = useState<BackgroundTargetInfo | null>(null);
  const [inspectedAmbient, setInspectedAmbient] = useState<InspectedAmbient | null>(null);
  const [codexPrefill, setCodexPrefill] = useState<CodexDraftInput | null>(null);
  const [textScale, setTextScale] = useState<TextScale>(initialTextScale);
  const [reduceMotion, setReduceMotion] = useState<boolean>(initialReduceMotion);
  const [adviseNpcId, setAdviseNpcId] = useState<string | null>(null);
  const [phoneOpen, setPhoneOpen] = useState(false);
  const [dateModalOpen, setDateModalOpen] = useState(false);
  const [activeMinigame, setActiveMinigame] = useState<{ game: MinigameId; npcId?: string } | null>(null);
  const [solToast, setSolToast] = useState<AffectionToastData | null>(null);

  const mainProfile = resolveProfileForTask(llmSettings, 'main_rp');
  const llmReady = isProfileConfigured(mainProfile);
  const battleViewMode = state.uiPrefs?.battleViewMode ?? 'stage';
  const speechStyle = state.uiPrefs?.speechStyle ?? 'inline_tag';
  const portraitOverrides = state.portraitOverrides ?? {};
  const allNodes = useMemo(() => getAllWorldNodes(pack, state), [pack, state.dynamicNodes, state.resolvedExitTargets]);
  const node = findWorldNode(pack, state, state.currentNodeId);
  const player = state.partyIds.map((id) => state.entities[id]).find((entity) => entity?.isPlayer);
  const livingEnemies = useMemo(() => (state.combat ? Object.values(state.combat.enemies).filter((enemy) => !enemy.dead) : []), [state.combat]);
  const activeTargetId = selectedTargetId && livingEnemies.some((enemy) => enemy.id === selectedTargetId) ? selectedTargetId : livingEnemies[0]?.id ?? null;
  const activeTurnId = getCurrentTurnEntityId(state);
  const playerCanAct = Boolean(state.combat?.active && isPlayerTurn(state) && !state.pendingRoll && !isPlayingAnim);
  const combatDefeat = Boolean(state.combat && !state.combat.active && state.combat.lastOutcome === 'defeat');
  const readyQuestCount = state.bounties.filter((quest) => quest.status === 'completed').length;
  const activeQuestCount = state.bounties.filter((quest) => quest.status === 'active').length;
  const activeArc = state.storyArcs.find((arc) => arc.status === 'active');
  const ctxStats = useMemo(
    () => estimateContextTokens(state, pack, mainProfile.contextBudgetTokens),
    [state, pack, mainProfile.contextBudgetTokens],
  );
  const isRpgMode = (state.gameMode ?? 'rpg') === 'rpg';
  const isSolMode = (state.gameMode ?? 'rpg') === 'slice_of_life';
  const effectiveSolTheme: 'cream' | 'lamp' = useMemo(() => {
    const pref = state.lifeSim?.config.themePref ?? 'auto';
    if (pref === 'cream' || pref === 'lamp') return pref;
    return state.lifeSim?.slot === 'night' ? 'lamp' : 'cream';
  }, [state.lifeSim?.config.themePref, state.lifeSim?.slot]);
  const solResidentsHere = useMemo(
    () => (isSolMode ? getNpcsAtVenue(state, state.currentNodeId) : []),
    [isSolMode, state.entities, state.lifeSim, state.currentNodeId],
  );
  const phoneUnreadCount = isSolMode ? getUnreadThreadCount(state.lifeSim?.phone) : 0;
  const solWorldJobs = useMemo(
    () => (isSolMode ? getSolWorldJobs(state) : []),
    [isSolMode, state.lifeSim?.jobs, state.lifeSim?.config.templateId],
  );
  const solWorldEvents = useMemo(
    () => (isSolMode ? getSolWorldEvents(state) : []),
    [isSolMode, state.lifeSim?.events, state.lifeSim?.config.templateId],
  );
  const activeLifeEvent = useMemo(() => {
    if (!isSolMode || !state.lifeSim?.activeEventId) return null;
    return solWorldEvents.find((e) => e.id === state.lifeSim!.activeEventId) ?? null;
  }, [isSolMode, solWorldEvents, state.lifeSim?.activeEventId]);
  const solJobHere = useMemo(
    () => (isSolMode ? solWorldJobs.find((j) => j.venueNodeId === state.currentNodeId) : undefined),
    [isSolMode, solWorldJobs, state.currentNodeId],
  );
  const solTrainHere = useMemo(() => {
    if (!isSolMode) return undefined;
    switch (state.currentNodeId) {
      case 'hl_library': return { statKey: 'wit' as const, label: 'Study · +Wit' };
      case 'hl_gym': return { statKey: 'fitness' as const, label: 'Train · +Fitness' };
      case 'hl_park': return { statKey: 'empathy' as const, label: 'Volunteer · +Empathy' };
      case 'hl_home': return { statKey: 'craft' as const, label: 'Sketch / Craft' };
      case 'hl_cafe': return { statKey: 'charm' as const, label: 'Chat & Learn · +Charm' };
      case 'ah_campus': return { statKey: 'wit' as const, label: 'Study · +Wit' };
      case 'ah_kitchen': return { statKey: 'craft' as const, label: 'Cook / Prep · +Craft' };
      case 'ah_rooftop': return { statKey: 'empathy' as const, label: 'Tend Herbs · +Empathy' };
      case 'ah_cafe': return { statKey: 'charm' as const, label: 'Chat & Learn · +Charm' };
      case 'ah_living': return { statKey: 'fitness' as const, label: 'Stretch · +Fitness' };
      case 'sol_origin': return { statKey: 'craft' as const, label: 'Practice / Craft' };
      default: return undefined;
    }
  }, [isSolMode, state.currentNodeId]);
  const solEventHere = useMemo(() => {
    if (!isSolMode) return undefined;
    return getAvailableEventsAtCurrentVenue(state, solWorldEvents)[0];
  }, [isSolMode, state, solWorldEvents]);
  const adviseNpc = adviseNpcId ? state.entities[adviseNpcId] ?? null : null;
  const showBattleStage =
    !showWelcome &&
    !studioMode &&
    isRpgMode &&
    Boolean(state.combat?.active || (battleViewMode === 'stage' && (isPlayingAnim || hasEndBanner || combatDefeat)));

  const hpLabel = ruleset.resourcePools.find((p) => p.key === 'hp')?.label ?? 'Health';
  const mpLabel = ruleset.resourcePools.find((p) => p.key === 'mp')?.label ?? 'Focus';
  const currencyLabel = ruleset.currencies[0]?.label.toLowerCase() ?? 'gold';
  const currentSceneBgId = node ? state.nodeBackgroundOverrides?.[node.id] ?? node.backgroundId : undefined;

  const targetOptions = useMemo(() => {
    const options = [{ id: 'all', label: 'All' }, { id: 'party', label: 'Party' }];
    for (const id of state.partyIds) {
      const entity = state.entities[id];
      if (entity && !entity.isPlayer) options.push({ id: entity.id, label: `@${entity.name}` });
    }
    for (const npc of node?.ambientNpcs ?? []) options.push({ id: npc.id, label: `@${npc.name.split(' ').at(-1) ?? npc.name}` });
    return options;
  }, [state.partyIds, state.entities, node]);
  const effectiveChatTargetId = targetOptions.some((option) => option.id === chatTargetId) ? chatTargetId : 'all';

  const playerSlot = state.combat?.turnOrder.find((slot) => slot.entityId === player?.id);
  const targetSlot = activeTargetId ? state.combat?.turnOrder.find((slot) => slot.entityId === activeTargetId) : undefined;

  useEffect(() => { try { localStorage.setItem('tadv_text_scale', textScale); } catch { /* Device preference remains in memory. */ } }, [textScale]);
  useEffect(() => { try { localStorage.setItem('tadv_reduce_motion', String(reduceMotion)); } catch { /* Device preference remains in memory. */ } }, [reduceMotion]);
  useEffect(() => {
    if (activeEvent?.type === 'encounter_start') dispatch({ type: 'SET_UI_PREFS', patch: { battleViewMode: 'stage' } });
  }, [activeEvent?.id, activeEvent?.type, dispatch]);
  useEffect(() => {
    setDrawer(null);
    setSelectedTargetId(null);
    setChatTargetId('all');
    setPhoneOpen(false);
    setDateModalOpen(false);
    setAdviseNpcId(null);
    setActiveMinigame(null);
    setSolToast(null);
  }, [state.campaignId]);
  useEffect(() => {
    if (!showBattleStage) return;
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !state.combat?.active) {
        dispatch({ type: 'SET_UI_PREFS', patch: { battleViewMode: 'feed' } });
      }
    };
    document.addEventListener('keydown', handleEscape);
    return () => document.removeEventListener('keydown', handleEscape);
  }, [showBattleStage, state.combat?.active, dispatch]);

  const closeDrawer = useCallback(() => setDrawer(null), []);
  const closeCampaigns = useCallback(() => setCampaignOpen(false), []);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    const listener = CapacitorApp.addListener('backButton', ({ canGoBack }) => {
      if (portraitTarget) setPortraitTarget(null);
      else if (bgTarget) setBgTarget(null);
      else if (inspectedRecord) setInspectedRecord(null);
      else if (compactionDraft) setCompactionDraft(null);
      else if (pendingExpansion) setPendingExpansion(null);
      else if (inspectedAmbient) setInspectedAmbient(null);
      else if (activeMinigame) setActiveMinigame(null);
      else if (dateModalOpen) setDateModalOpen(false);
      else if (adviseNpcId) setAdviseNpcId(null);
      else if (phoneOpen) setPhoneOpen(false);
      else if (activeLifeEvent) dispatch({ type: 'SOL_CLEAR_ACTIVE_EVENT' });
      else if (campaignOpen) setCampaignOpen(false);
      else if (drawer) setDrawer(null);
      else if (studioMode) setStudioMode(null);
      else if (showBattleStage) dispatch({ type: 'SET_UI_PREFS', patch: { battleViewMode: 'feed' } });
      else if (!showWelcome) returnToLanding();
      else if (canGoBack) window.history.back();
      else void CapacitorApp.exitApp();
    });
    return () => { void listener.then((handle) => handle.remove()); };
  }, [portraitTarget, bgTarget, inspectedRecord, compactionDraft, pendingExpansion, inspectedAmbient, activeMinigame, dateModalOpen, adviseNpcId, phoneOpen, activeLifeEvent, campaignOpen, drawer, studioMode, showBattleStage, showWelcome, dispatch, returnToLanding, setCompactionDraft, setPendingExpansion]);

  function openSettings(section: SettingsSection = 'general') {
    setSettingsSection(section);
    setDrawer('settings');
  }

  function handleInspectSpeaker(speakerId: string) {
    const entity = state.entities[speakerId];
    if (entity) {
      setDrawer(entity.isPlayer ? 'character' : 'party');
      return;
    }
    const ambient = node?.ambientNpcs.find((npc) => npc.id === speakerId) ?? allNodes.flatMap((worldNode) => worldNode.ambientNpcs).find((npc) => npc.id === speakerId);
    if (ambient) setInspectedAmbient(ambient);
  }

  function handleSaveToCodex(entry: FeedEntry) {
    const suggestedTitle = entry.speaker ? `${entry.speaker.name} — Note` : entry.text.split(/[.!?]/)[0].slice(0, 42).trim() || 'Saved Fact';
    setCodexPrefill({
      title: suggestedTitle,
      category: entry.speaker ? 'npc' : entry.kind === 'quest' ? 'rumor' : 'lore',
      summary: entry.text,
      keywords: [...(entry.speaker ? [entry.speaker.name] : []), ...(node ? [node.name.split(' ')[0]] : [])],
      linkedEntityIds: entry.speaker ? [entry.speaker.id] : [],
      visibility: 'player',
      pinned: false,
      sourceTurn: state.turnCount,
    });
    setDrawer('codex');
  }

  function handleExit(exit: NodeExit) {
    setExpansionMsg(null);
    setDrawer(null);
    if (isExitCharted(exit, state, pack)) dispatch({ type: 'TRAVEL', toNodeId: exit.toNodeId });
    else requestOrExpandExit(exit);
  }

  function handleFastTravel(nodeId: string) {
    setDrawer(null);
    dispatch({ type: 'TRAVEL', toNodeId: nodeId, allowFastTravel: true });
  }

  function inspectEntity(entity: Entity) {
    setDrawer(entity.isPlayer ? 'character' : 'party');
  }

  const sharedDrawer = (
    <DrawerSheet
      solTheme={effectiveSolTheme}
      onOpenAdvise={(npcId) => setAdviseNpcId(npcId)}
      onSolToast={(toast) => setSolToast(toast)}
      onOpenEvent={(eventId) => {
        setDrawer(null);
        dispatch({ type: 'SOL_TRIGGER_ENCOUNTER', eventId });
      }}
      tab={drawer}
      settingsSection={settingsSection}
      onChangeSettingsSection={setSettingsSection}
      onClose={closeDrawer}
      onSwitchTab={setDrawer}
      state={state}
      ruleset={ruleset}
      pack={pack}
      dispatch={dispatch}
      onOpenPortrait={(target) => {
        const ent = state.entities[target.targetId];
        setPortraitTarget({
          ...target,
          appearance: ent?.appearance,
          race: ent?.race,
          className: ent?.className,
          age: ent?.age,
          profile: ent?.profile,
        });
      }}
      codexPrefill={codexPrefill}
      onClearCodexPrefill={() => setCodexPrefill(null)}
      onSetTarget={setChatTargetId}
      llmSettings={llmSettings}
      onUpdateLlmSettings={updateLlmSettings}
      onResetAllTimeUsage={resetAllTimeUsage}
      inspectorLogs={inspectorLogs}
      onClearInspectorLogs={clearInspectorLogs}
      onInspectRecord={setInspectedRecord}
      onTestProfile={testLlmProfile}
      onAdvanceStoryArc={advanceStoryArc}
      onGenerateArcHook={generateArcHook}
      onGenerateLocalContracts={generateLocalContracts}
      onRecruitCompanion={recruitCompanion}
      onPersonalizeSkillTree={personalizeSkillTreeAi}
      onRequestCompact={generateCompactionDraft}
      rollingBackups={rollingBackups}
      savedCopies={savedCopies}
      onExportZip={exportZipBundle}
      onImportZip={importZipBundle}
      onSaveManualCopy={saveManualCopy}
      onRestoreBackup={restoreBackupSnapshot}
      onOpenCampaigns={() => {
        setDrawer(null);
        setCampaignOpen(true);
      }}
      onReturnHome={() => {
        setDrawer(null);
        returnToLanding();
      }}
      isLandingSettings={showWelcome || Boolean(studioMode)}
      onTravelExit={handleExit}
      onFastTravel={handleFastTravel}
      onStartDate={(entityIds, venueNodeId) => {
        dispatch({ type: 'SOL_START_DATE', entityIds, venueNodeId, profileId: 'date' });
        setDrawer(null);
        setDateModalOpen(true);
      }}
      textScale={textScale}
      onTextScaleChange={setTextScale}
      reduceMotion={reduceMotion}
      onReduceMotionChange={setReduceMotion}
      llmBusy={llmBusy}
    />
  );

  if (!hydrated) return <LoadingScreen />;

  if (studioMode) {
    return (
      <>
        <WorldCreationStudio
          resumeDraft={studioMode === 'resume'}
          llmReady={llmReady}
          llmBusy={llmBusy}
          novelAi={llmSettings.novelAi}
          onCancel={() => setStudioMode(null)}
          onOpenSettings={(section) => openSettings(section ?? 'apis')}
          onRunWorldAi={runWorldBuilderAi}
          onRunProtagonistAi={runProtagonistAssistAi}
          onCreateWorld={async (draft) => {
            await createCustomWorld(draft);
            setStudioMode(null);
          }}
        />
        {sharedDrawer}
        <RequestInspectorModal record={inspectedRecord} onClose={() => setInspectedRecord(null)} />
      </>
    );
  }

  if (showWelcome) {
    return (
      <>
        <LandingScreen
          worlds={savedCopies}
          llmReady={llmReady}
          activeModelLabel={mainProfile.model}
          hasDraft={hasSavedWorldDraft()}
          onCreateWorld={() => setStudioMode('new')}
          onResumeDraft={() => setStudioMode('resume')}
          onOpenWorld={async (campaignId) => {
            setCampaignOpen(false);
            await switchCampaign(campaignId);
          }}
          onDeleteWorld={deleteCampaign}
          onImport={importZipBundle}
          onOpenSettings={(section) => openSettings(section ?? 'general')}
        />
        {sharedDrawer}
        <RequestInspectorModal record={inspectedRecord} onClose={() => setInspectedRecord(null)} />
      </>
    );
  }

  const hasExplorationActions = Boolean(
    node &&
      (isSolMode ||
        node.encounterTable.length > 0 ||
        node.gatherTableId ||
        (node.chestLootTableId && !state.nodeChestLooted[node.id]) ||
        node.innCost !== undefined ||
        (node.safeZone && node.nodeType === 'town') ||
        node.hasBountyBoard ||
        node.hasShop ||
        node.ambientNpcs.length > 0 ||
        node.exits.length > 0),
  );
  const contextAvailable = Boolean(
    node && !state.pendingRoll && !combatDefeat && (state.combat?.active ? playerCanAct : hasExplorationActions),
  );
  const interfaceBlocked = showBattleStage || Boolean(drawer || phoneOpen || dateModalOpen || adviseNpc || activeMinigame || activeLifeEvent || campaignOpen || inspectedAmbient || pendingExpansion || compactionDraft || inspectedRecord || portraitTarget || bgTarget);

  return (
    <div
      className={
        isSolMode
          ? `sol-shell sol-theme-${effectiveSolTheme}${state.lifeSim?.config.contentMode === 'explicit' && state.lifeSim.activeScene ? ' sol-explicit-scene' : ''} font-scale-${textScale} relative mx-auto flex h-dvh w-full max-w-[480px] flex-col overflow-hidden border-x`
          : `game-shell font-scale-${textScale} relative mx-auto flex h-dvh w-full max-w-[480px] flex-col overflow-hidden border-x border-white/[0.06] text-slate-100`
      }
      data-reduce-motion={reduceMotion}
    >
      <div className="flex h-full min-h-0 min-w-0 flex-col overflow-hidden" inert={interfaceBlocked || undefined} aria-hidden={interfaceBlocked}>
        {isSolMode && state.lifeSim ? (
          <>
            <SoLHeader
              campaignName={state.campaignName}
              lifeSim={state.lifeSim}
              funds={state.currencies.gold ?? 0}
              effectiveTheme={effectiveSolTheme}
              canUndo={Boolean(state.previousState)}
              phoneUnreadCount={phoneUnreadCount}
              onOpenPhone={() => {
                dispatch({ type: 'SOL_OPEN_PHONE' });
                setPhoneOpen(true);
              }}
              onUndo={() => dispatch({ type: 'UNDO_LAST' })}
              onOpenCampaign={() => setCampaignOpen(true)}
              onOpenSettings={() => openSettings('general')}
              onCycleTheme={(next) => dispatch({ type: 'SOL_SET_THEME_PREF', themePref: next })}
            />
            <SoLPolaroidStrip
              node={node}
              residentsHere={solResidentsHere}
              onOpenMap={() => setDrawer('map')}
              onInspectNpc={(npcId) => {
                dispatch({ type: 'SOL_CHECK_SYNC_AMBIENT', entityId: npcId });
                setDrawer('party');
              }}
            />
            {state.lifeSim.config.contentMode === 'explicit' && state.lifeSim.activeScene ? (
              <ScenePulseStrip
                explicitScene={state.lifeSim.activeScene}
                entities={state.entities}
                visible={state.lifeSim.showScenePulse !== false}
                onToggleVisible={() =>
                  dispatch({
                    type: 'SOL_TOGGLE_SCENE_PULSE',
                    visible: state.lifeSim!.showScenePulse === false,
                  })
                }
                onSetExplicitPrefs={(patch) => dispatch({ type: 'SOL_SET_EXPLICIT_PREFS', ...patch })}
                onEndExplicitScene={() => dispatch({ type: 'SOL_END_EXPLICIT_SCENE' })}
              />
            ) : state.lifeSim.activeDate ? (
              <ScenePulseStrip
                pulse={state.lifeSim.activeDate}
                visible={state.lifeSim.showScenePulse !== false}
                onOpenDate={() => setDateModalOpen(true)}
                onQuickResolve={() => {
                  dispatch({ type: 'SOL_SCENE_BEAT', quickResolve: true });
                  setDateModalOpen(true);
                }}
                onToggleVisible={() =>
                  dispatch({
                    type: 'SOL_TOGGLE_SCENE_PULSE',
                    visible: state.lifeSim!.showScenePulse === false,
                  })
                }
              />
            ) : null}
          </>
        ) : (
          <>
            <GameHeader
              campaignName={state.campaignName}
              node={node}
              player={player}
              clock={state.clock}
              gold={state.currencies.gold ?? 0}
              currencyLabel={currencyLabel}
              hpLabel={hpLabel}
              mpLabel={mpLabel}
              contextPct={ctxStats.pct}
              saveStatus={saveStatus}
              canUndo={Boolean(state.previousState)}
              onUndo={() => dispatch({ type: 'UNDO_LAST' })}
              onOpenCampaign={() => setCampaignOpen(true)}
              onOpenSettings={() => openSettings('general')}
              onOpenUsage={() => openSettings('usage')}
            />
            <PartyStrip
              partyIds={state.partyIds}
              entities={state.entities}
              node={node}
              inCombat={Boolean(state.combat?.active)}
              activeTurnId={activeTurnId}
              portraitOverrides={portraitOverrides}
              autoRoll={state.autoRoll}
              onToggleAutoRoll={() => dispatch({ type: 'SET_AUTO_ROLL', enabled: !state.autoRoll })}
              onInspectEntity={inspectEntity}
              onInspectAmbient={setInspectedAmbient}
            />
          </>
        )}
        {isRpgMode && state.combat?.active && battleViewMode === 'feed' && (
          <EncounterBar state={state} enemies={livingEnemies} activeTargetId={activeTargetId} onSelectTarget={setSelectedTargetId} onOpenStage={() => dispatch({ type: 'SET_UI_PREFS', patch: { battleViewMode: 'stage' } })} />
        )}
        <StoryFeed
          entries={state.feed}
          node={node}
          day={state.clock.day}
          activeArc={activeArc}
          sceneBackgroundId={currentSceneBgId}
          onEditSceneBackground={
            node
              ? () =>
                  setBgTarget({
                    nodeId: node.id,
                    locationName: node.name,
                    region: node.region,
                    description: node.description,
                    genre: state.worldConfig?.genre,
                    safeZone: node.safeZone,
                    currentBackgroundId: currentSceneBgId,
                  })
              : undefined
          }
          speechStyle={speechStyle}
          portraitOverrides={portraitOverrides}
          playerId={player?.id}
          llmBusy={llmBusy}
          narratorName={mainProfile.name}
          reduceMotion={reduceMotion}
          onInspectSpeaker={handleInspectSpeaker}
          onSaveToCodex={handleSaveToCodex}
          onInspectRequest={(inspectorId) => {
            const record = inspectorLogs.find((item) => item.id === inspectorId);
            if (record) setInspectedRecord(record);
          }}
          onEditEntry={(entryId, text) => dispatch({ type: 'EDIT_FEED_ENTRY', entryId, text })}
          onSwipeEntry={(entryId, direction) => dispatch({ type: 'SWIPE_FEED_ENTRY', entryId, direction })}
        />

        {llmFailure && (
          <LlmFailureCard
            failure={llmFailure}
            canUndo={Boolean(state.previousState)}
            onDismiss={() => setLlmFailure(null)}
            onRetry={retryFailedLlmTurn}
            onApplyRaw={applyRawEditedLlmTurn}
            onUndo={() => {
              setLlmFailure(null);
              dispatch({ type: 'UNDO_LAST' });
            }}
            onOpenSettings={() => {
              setLlmFailure(null);
              openSettings('apis');
            }}
          />
        )}
        {!isSolMode && !showBattleStage && state.pendingRoll && <RollCard key={state.pendingRoll.id} request={state.pendingRoll} onRoll={(advantage, ids) => resolvePendingRoll(advantage, ids)} onCancel={() => dispatch({ type: 'CANCEL_PENDING_ROLL' })} />}
        {!isSolMode && !showBattleStage && combatDefeat && <DefeatBanner onRecover={() => dispatch({ type: 'RESET_DEFEAT_TO_TOWN' })} />}

        <footer className={isSolMode ? 'pb-safe shrink-0' : 'pb-safe shrink-0 bg-[#0d1118]'}>
          {isSolMode && state.lifeSim?.config.contentMode === 'explicit' && state.lifeSim.activeScene && (
            <ExplicitCommandTray
              scene={state.lifeSim.activeScene}
              state={state}
              llmReady={llmReady}
              llmBusy={llmBusy}
              onSetTempo={(tempo) => dispatch({ type: 'SOL_SET_EXPLICIT_TEMPO', tempo })}
              onSetTarget={(targetId) => dispatch({ type: 'SOL_SET_EXPLICIT_TARGET', targetId })}
              onSetPosition={(position, customPosition) =>
                dispatch({ type: 'SOL_SET_EXPLICIT_POSITION', position, customPosition })
              }
              onTapCommand={(cmd, note) => {
                if (llmBusy) return;
                const activeScene = state.lifeSim!.activeScene!;
                const targetId = activeScene.targetId;
                dispatch({
                  type: 'SOL_EXPLICIT_COMMAND',
                  commandId: cmd.id,
                  tempo: activeScene.tempo,
                  note,
                  targetId: activeScene.targetId,
                  position: activeScene.position,
                  customPosition: activeScene.customPosition,
                });
                if (llmReady && !cmd.isWrap) {
                  const targetLabel =
                    activeScene.targetId === 'all'
                      ? activeScene.partnerIds.map((id) => state.entities[id]?.name ?? id).join(' and ')
                      : state.entities[activeScene.targetId]?.name ?? activeScene.targetId;
                  const noteSuffix = note ? ` Note: ${note}` : '';
                  void sendLlmTurn(
                    `[Command: ${cmd.label} | tempo=${activeScene.tempo} | position=${activeScene.position}${activeScene.position === 'custom' && activeScene.customPosition ? `:${activeScene.customPosition}` : ''} | target=${targetLabel}] ${cmd.promptHint}${noteSuffix}`,
                    targetId,
                  );
                }
              }}
              onWrapScene={() => dispatch({ type: 'SOL_END_EXPLICIT_SCENE' })}
            />
          )}
          <RpComposer
            targetOptions={targetOptions}
            targetId={effectiveChatTargetId}
            onTargetChange={setChatTargetId}
            llmReady={llmReady}
            llmBusy={llmBusy}
            profileLabel={mainProfile.model}
            onOpenNarratorSettings={() => openSettings('apis')}
            onSend={(text, targetId) => void sendLlmTurn(text, targetId)}
            onRegenerate={regenerateLastTurn}
            onContinue={continueLastTurn}
            canRegenerate={Boolean(state.previousState)}
            contextAvailable={contextAvailable}
          >
            {contextAvailable && node && !state.combat?.active && (
              <ContextActions
                node={node}
                currencyShortLabel={currencyLabel}
                readyQuestCount={readyQuestCount}
                chestLooted={Boolean(state.nodeChestLooted[node.id])}
                combatEnabled={isRpgMode}
                solMode={isSolMode}
                onFight={() => dispatch({ type: 'START_ENCOUNTER' })}
                onGather={() => dispatch({ type: 'GATHER' })}
                onOpenChest={() => dispatch({ type: 'OPEN_CHEST' })}
                onRest={() => dispatch({ type: 'REST_INN' })}
                onRelax={() => dispatch({ type: 'SOL_PASS_SLOT', mode: 'relax' })}
                onSleep={() => dispatch({ type: 'SOL_SLEEP' })}
                solNpcsHere={solResidentsHere.map((npc) => ({
                  id: npc.id,
                  name: npc.name,
                  met: Boolean(npc.relationship?.met),
                  adviseDone: Boolean(npc.relationship?.dailyAdviseDone),
                  giftDone: Boolean(npc.relationship?.dailyGiftGiven),
                }))}
                solJobHere={solJobHere ? { id: solJobHere.id, title: solJobHere.title } : undefined}
                solTrainHere={solTrainHere}
                solEventHere={solEventHere ? { id: solEventHere.id, title: solEventHere.title } : undefined}
                onWorkShift={(jobId) => dispatch({ type: 'SOL_WORK_SHIFT', jobId })}
                onTrain={() => {
                  if (solTrainHere) {
                    dispatch({
                      type: 'SOL_TRAIN_ACTIVITY',
                      statKey: solTrainHere.statKey,
                      label: solTrainHere.label,
                      venueNodeId: state.currentNodeId,
                    });
                  }
                }}
                onOpenEvent={(eventId) => dispatch({ type: 'SOL_TRIGGER_ENCOUNTER', eventId })}
                onOpenAdvise={(npcId) => setAdviseNpcId(npcId)}
                onStartDate={(npcId) => {
                  dispatch({ type: 'SOL_START_DATE', entityIds: [npcId], venueNodeId: state.currentNodeId, profileId: 'date' });
                  setDateModalOpen(true);
                }}
                onMeetNpc={(npcId) => {
                  dispatch({ type: 'SOL_CHECK_SYNC_AMBIENT', entityId: npcId });
                  setSolToast({ id: Date.now(), label: `Met ${state.entities[npcId]?.name ?? 'Resident'}!`, tone: 'neutral' });
                }}
                onOpenBonds={() => setDrawer('party')}
                onOpenQuests={() => setDrawer('quests')}
                onOpenShop={() => setDrawer('shop')}
                onTalk={(npcId) => dispatch({ type: 'TALK_AMBIENT', npcId })}
                onExit={handleExit}
                isExitCharted={(exit) => isExitCharted(exit, state, pack)}
              />
            )}
            {contextAvailable && isRpgMode && state.combat?.active && playerCanAct && player && activeTargetId && (
              <CombatActionBar
                state={state}
                pack={pack}
                ruleset={ruleset}
                player={player}
                targetId={activeTargetId}
                targetName={state.combat.enemies[activeTargetId]?.name}
                selectedAllyId={selectedAllyId}
                onSelectAlly={setSelectedAllyId}
                playerBand={playerSlot?.band ?? player.defaultBand}
                targetBand={targetSlot?.band ?? 'Melee'}
                movedThisTurn={Boolean(playerSlot?.movedThisTurn)}
                onYield={() =>
                  dispatch({
                    type: 'END_COMBAT',
                    outcome: 'yielded',
                    summary: `${player.name} yields from ${state.combat?.encounterLabel ?? 'combat'}.`,
                  })
                }
                dispatch={dispatch}
              />
            )}
          </RpComposer>
          <BottomNav
            mode={isSolMode ? 'slice_of_life' : 'rpg'}
            active={drawer === 'character' || drawer === 'party' || drawer === 'bag' || drawer === 'shop' || drawer === 'quests' || drawer === 'map' || drawer === 'codex' ? (drawer === 'shop' ? 'bag' : drawer === 'codex' ? 'map' : drawer) : null}
            readyQuestCount={readyQuestCount}
            activeQuestCount={activeQuestCount}
            heroPointBadge={(player?.unspentStatPoints ?? 0) + (player?.unspentSkillPoints ?? 0)}
            partyPointBadge={state.partyIds
              .map((id) => state.entities[id])
              .filter((e): e is Entity => Boolean(e && !e.isPlayer))
              .reduce((sum, e) => sum + (e.unspentStatPoints ?? 0) + (e.unspentSkillPoints ?? 0), 0)}
            onSelect={(panel) => setDrawer((current) => (current === panel ? null : panel))}
          />
        </footer>
      </div>

      {showBattleStage && (
        <BattleStage
          state={state}
          pack={pack}
          ruleset={ruleset}
          node={node}
          activeEvent={activeEvent}
          isPlayingAnim={isPlayingAnim}
          isFastForward={state.autoRoll}
          selectedTargetId={activeTargetId}
          onSelectTarget={setSelectedTargetId}
          selectedAllyId={selectedAllyId}
          onSelectAlly={setSelectedAllyId}
          llmReady={llmReady}
          onNarrateAftermath={narrateBattleAftermath}
          onResolveRoll={resolvePendingRoll}
          onSkipAnim={skipAnimations}
          onCloseToFeed={() => dispatch({ type: 'SET_UI_PREFS', patch: { battleViewMode: 'feed' } })}
          onDismissEndBanner={dismissEndBanner}
          dispatch={dispatch}
          fallbackEnemies={lastEnemies}
          fallbackTurnOrder={lastTurnOrder}
        />
      )}

      {inspectedAmbient && <AmbientNpcDialog npc={inspectedAmbient} portraitOverrides={portraitOverrides} onClose={() => setInspectedAmbient(null)} onTalk={() => { dispatch({ type: 'TALK_AMBIENT', npcId: inspectedAmbient.id }); setInspectedAmbient(null); }} onTarget={() => { setChatTargetId(inspectedAmbient.id); setInspectedAmbient(null); }} onPhoto={(target) => { setPortraitTarget(target); setInspectedAmbient(null); }} />}
      {pendingExpansion && <ExpansionDialog pending={pendingExpansion} busy={llmBusy} message={expansionMsg} onClose={() => setPendingExpansion(null)} onExpand={async (mode) => { const result = await expandUnchartedExit(mode); if (!result.ok) setExpansionMsg(result.message); }} />}
      <CompactionModal draft={compactionDraft} onCancel={() => setCompactionDraft(null)} onConfirm={(finalDraft) => void confirmCompaction(finalDraft)} />
      {sharedDrawer}
      {isSolMode && (
        <div className={`sol-shell sol-theme-${effectiveSolTheme}`}>
          <AdviseModal
            key={adviseNpc?.id ?? 'advise_none'}
            npc={adviseNpc}
            state={state}
            onAnswer={(entityId, choiceId) => {
              dispatch({ type: 'SOL_ANSWER_ADVISE', entityId, choiceId });
              const prompt = adviseNpc?.name ?? '';
              setSolToast({ id: Date.now(), label: '+Bond', sub: prompt, tone: 'positive' });
            }}
            onClose={() => setAdviseNpcId(null)}
          />
          <AffectionToast
            toast={solToast}
            reduceMotion={reduceMotion}
            onDone={() => setSolToast(null)}
          />
          <PhoneModal
            open={phoneOpen}
            state={state}
            pack={pack}
            solTheme={effectiveSolTheme}
            onClose={() => setPhoneOpen(false)}
            onMarkRead={(entityId) => dispatch({ type: 'SOL_MARK_THREAD_READ', entityId })}
            onReplyChoice={(entityId, messageId, choiceId) =>
              dispatch({ type: 'SOL_REPLY_PHONE_CHOICE', entityId, messageId, choiceId })
            }
            onSendAiReply={sendPhoneAiReply}
            aiBusy={llmBusy}
            onOpenBonds={() => setDrawer('party')}
          />
          <EventChoiceModal
            event={activeLifeEvent}
            state={state}
            solTheme={effectiveSolTheme}
            onChoose={(eventId, choiceId) =>
              dispatch({ type: 'SOL_RESOLVE_EVENT_CHOICE', eventId, choiceId })
            }
            onClose={() => dispatch({ type: 'SOL_CLEAR_ACTIVE_EVENT' })}
          />
          {dateModalOpen && state.lifeSim?.activeDate && (
            <DateModal
              state={state}
              solTheme={effectiveSolTheme}
              llmReady={llmReady}
              onBeat={(input) => dispatch({ type: 'SOL_SCENE_BEAT', ...input })}
              onQuickResolve={() => dispatch({ type: 'SOL_SCENE_BEAT', quickResolve: true })}
              onFinish={() => {
                dispatch({ type: 'SOL_FINISH_DATE' });
                setDateModalOpen(false);
              }}
              onLaunchMinigame={(game) => {
                setActiveMinigame({ game, npcId: state.lifeSim?.activeDate?.entityIds[0] });
              }}
              onNarrateAi={() => {
                const names = (state.lifeSim?.activeDate?.entityIds ?? [])
                  .map((id) => state.entities[id]?.name ?? id)
                  .join(' and ');
                setDateModalOpen(false);
                void sendLlmTurn(
                  `Narrate the current hangout beat with ${names}. Vibe so far: ${state.lifeSim?.activeDate?.summary ?? 'getting started'}.`,
                  state.lifeSim?.activeDate?.entityIds[0] ?? 'all',
                );
              }}
              onClose={() => setDateModalOpen(false)}
            />
          )}
          {activeMinigame?.game === 'order_builder' && (
            <OrderBuilder
              solTheme={effectiveSolTheme}
              onComplete={(score) => {
                dispatch({ type: 'SOL_APPLY_MINIGAME_RESULT', game: 'order_builder', score });
                setActiveMinigame(null);
              }}
              onCancel={() => setActiveMinigame(null)}
            />
          )}
          {activeMinigame?.game === 'shelf_match' && (
            <ShelfMatch
              solTheme={effectiveSolTheme}
              reduceMotion={reduceMotion}
              onComplete={(score) => {
                dispatch({ type: 'SOL_APPLY_MINIGAME_RESULT', game: 'shelf_match', score });
                setActiveMinigame(null);
              }}
              onCancel={() => setActiveMinigame(null)}
            />
          )}
          {activeMinigame?.game === 'conversation_deck' && activeMinigame.npcId && (
            <ConversationDeck
              state={state}
              npcId={activeMinigame.npcId}
              solTheme={effectiveSolTheme}
              onComplete={(score) => {
                dispatch({ type: 'SOL_APPLY_MINIGAME_RESULT', game: 'conversation_deck', score });
                setActiveMinigame(null);
              }}
              onCancel={() => setActiveMinigame(null)}
            />
          )}
          {activeMinigame?.game === 'rhythm_ring' && (
            <RhythmRingTap
              solTheme={effectiveSolTheme}
              reduceMotion={reduceMotion}
              onComplete={(score) => {
                dispatch({ type: 'SOL_APPLY_MINIGAME_RESULT', game: 'rhythm_ring', score });
                setActiveMinigame(null);
              }}
              onCancel={() => setActiveMinigame(null)}
            />
          )}
        </div>
      )}
      <RequestInspectorModal record={inspectedRecord} onClose={() => setInspectedRecord(null)} />
      <PortraitUploader
        target={portraitTarget}
        overrides={portraitOverrides}
        novelAi={llmSettings.novelAi}
        worldGenre={state.worldConfig?.genre}
        onOpenImageSettings={() => openSettings('image_gen')}
        onClose={() => setPortraitTarget(null)}
        onAssign={(portraitId, fit) => {
          if (!portraitTarget) return;
          dispatch({ type: 'SET_PORTRAIT', targetKind: portraitTarget.targetKind, targetId: portraitTarget.targetId, portraitId, fit });
        }}
      />
      <BackgroundPickerModal
        target={bgTarget}
        novelAi={llmSettings.novelAi}
        onOpenImageSettings={() => openSettings('image_gen')}
        onClose={() => setBgTarget(null)}
        onAssign={(backgroundId) => {
          if (!bgTarget) return;
          dispatch({ type: 'SET_NODE_BACKGROUND', nodeId: bgTarget.nodeId, backgroundId });
          setBgTarget((prev) => (prev ? { ...prev, currentBackgroundId: backgroundId } : null));
        }}
      />
      {campaignOpen && (
        <CampaignManager
          campaigns={savedCopies}
          activeCampaignId={state.campaignId}
          onClose={closeCampaigns}
          onCreateNewWorld={() => setStudioMode('new')}
          onReturnHome={returnToLanding}
          onSwitch={switchCampaign}
          onDelete={deleteCampaign}
          onReset={resetCurrentCampaign}
          onDuplicate={saveManualCopy}
          onImport={importZipBundle}
        />
      )}
    </div>
  );
}

export default App;
