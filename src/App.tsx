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
      else if (campaignOpen) setCampaignOpen(false);
      else if (drawer) setDrawer(null);
      else if (studioMode) setStudioMode(null);
      else if (showBattleStage) dispatch({ type: 'SET_UI_PREFS', patch: { battleViewMode: 'feed' } });
      else if (!showWelcome) returnToLanding();
      else if (canGoBack) window.history.back();
      else void CapacitorApp.exitApp();
    });
    return () => { void listener.then((handle) => handle.remove()); };
  }, [portraitTarget, bgTarget, inspectedRecord, compactionDraft, pendingExpansion, inspectedAmbient, campaignOpen, drawer, studioMode, showBattleStage, showWelcome, dispatch, returnToLanding, setCompactionDraft, setPendingExpansion]);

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
      (node.encounterTable.length > 0 ||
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
  const interfaceBlocked = showBattleStage || Boolean(drawer || campaignOpen || inspectedAmbient || pendingExpansion || compactionDraft || inspectedRecord || portraitTarget || bgTarget);

  return (
    <div className={`game-shell font-scale-${textScale} relative mx-auto flex h-dvh w-full max-w-[480px] flex-col overflow-hidden border-x border-white/[0.06] text-slate-100`} data-reduce-motion={reduceMotion}>
      <div className="flex h-full min-h-0 min-w-0 flex-col overflow-hidden" inert={interfaceBlocked || undefined} aria-hidden={interfaceBlocked}>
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
        {state.combat?.active && battleViewMode === 'feed' && (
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
        {!showBattleStage && state.pendingRoll && <RollCard key={state.pendingRoll.id} request={state.pendingRoll} onRoll={(advantage, ids) => resolvePendingRoll(advantage, ids)} onCancel={() => dispatch({ type: 'CANCEL_PENDING_ROLL' })} />}
        {!showBattleStage && combatDefeat && <DefeatBanner onRecover={() => dispatch({ type: 'RESET_DEFEAT_TO_TOWN' })} />}

        <footer className="pb-safe shrink-0 bg-[#0d1118]">
          <RpComposer
            targetOptions={targetOptions}
            targetId={effectiveChatTargetId}
            onTargetChange={setChatTargetId}
            llmReady={llmReady}
            llmBusy={llmBusy}
            profileLabel={mainProfile.model}
            onOpenNarratorSettings={() => openSettings('apis')}
            onSend={(text, targetId) => void sendLlmTurn(text, targetId)}
            contextAvailable={contextAvailable}
          >
            {contextAvailable && node && !state.combat?.active && (
              <ContextActions
                node={node}
                currencyShortLabel={currencyLabel}
                readyQuestCount={readyQuestCount}
                chestLooted={Boolean(state.nodeChestLooted[node.id])}
                combatEnabled={isRpgMode}
                onFight={() => dispatch({ type: 'START_ENCOUNTER' })}
                onGather={() => dispatch({ type: 'GATHER' })}
                onOpenChest={() => dispatch({ type: 'OPEN_CHEST' })}
                onRest={() => dispatch({ type: 'REST_INN' })}
                onOpenQuests={() => setDrawer('quests')}
                onOpenShop={() => setDrawer('shop')}
                onTalk={(npcId) => dispatch({ type: 'TALK_AMBIENT', npcId })}
                onExit={handleExit}
                isExitCharted={(exit) => isExitCharted(exit, state, pack)}
              />
            )}
            {contextAvailable && state.combat?.active && playerCanAct && player && activeTargetId && (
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
