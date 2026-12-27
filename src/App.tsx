import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { BattleStage } from './components/BattleStage';
import { CompactionModal } from './components/CompactionModal';
import { FeedMessage } from './components/FeedMessage';
import { PortraitFrame } from './components/PortraitFrame';
import { PortraitTargetInfo, PortraitUploader } from './components/PortraitUploader';
import { RequestInspectorModal } from './components/RequestInspectorModal';
import { RollCard } from './components/RollCard';
import { DrawerSheet, DrawerTab, SettingsSection } from './components/SimplePanels';
import { resolveProfileForTask } from './data/llmDefaults';
import {
  canReachBand,
  CodexDraftInput,
  estimateContextTokens,
  findWorldNode,
  formatClockShort,
  getAllWorldNodes,
  getCurrentTurnEntityId,
  getItemDef,
  getSkillDef,
  getWeaponRange,
  isExitCharted,
  isPlayerTurn,
} from './engine';
import { isProfileConfigured, useGameStore } from './store/useGameStore';
import { FeedEntry } from './types/game';
import { RequestInspectorRecord } from './types/llm';

interface InspectedAmbient {
  id: string;
  name: string;
  blurb: string;
}

export function App() {
  const {
    state,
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
  } = useGameStore();
  const [drawer, setDrawer] = useState<DrawerTab>(null);
  const [settingsSection, setSettingsSection] = useState<SettingsSection>('general');
  const [inspectedRecord, setInspectedRecord] = useState<RequestInspectorRecord | null>(null);
  const [editingRawText, setEditingRawText] = useState<string | null>(null);
  const [expansionMsg, setExpansionMsg] = useState<string | null>(null);
  const [selectedTargetId, setSelectedTargetId] = useState<string | null>(null);
  const [chatTargetId, setChatTargetId] = useState<string>('all');
  const [inputText, setInputText] = useState('');
  const [portraitTarget, setPortraitTarget] = useState<PortraitTargetInfo | null>(null);
  const [inspectedAmbient, setInspectedAmbient] = useState<InspectedAmbient | null>(null);
  const [codexPrefill, setCodexPrefill] = useState<CodexDraftInput | null>(null);
  const feedContainerRef = useRef<HTMLElement | null>(null);

  const mainProfile = resolveProfileForTask(llmSettings, 'main_rp');
  const llmReady = isProfileConfigured(mainProfile);

  const battleViewMode = state.uiPrefs?.battleViewMode ?? 'stage';
  const speechStyle = state.uiPrefs?.speechStyle ?? 'inline_tag';
  const portraitOverrides = state.portraitOverrides ?? {};

  const allNodes = useMemo(() => getAllWorldNodes(pack, state), [pack, state.dynamicNodes]);
  const node = findWorldNode(pack, state, state.currentNodeId);
  const player = state.partyIds.map((id) => state.entities[id]).find((e) => e?.isPlayer);
  const livingEnemies = useMemo(
    () => (state.combat ? Object.values(state.combat.enemies).filter((e) => !e.dead) : []),
    [state.combat],
  );

  const activeTargetId =
    selectedTargetId && livingEnemies.some((e) => e.id === selectedTargetId)
      ? selectedTargetId
      : livingEnemies[0]?.id ?? null;

  const activeTurnId = getCurrentTurnEntityId(state);
  const playerCanAct = Boolean(state.combat?.active && isPlayerTurn(state) && !state.pendingRoll);
  const combatDefeat = Boolean(
    state.combat && !state.combat.active && state.combat.lastOutcome === 'defeat',
  );

  const readyQuestCount = state.bounties.filter((q) => q.status === 'completed').length;
  const activeQuestCount = state.bounties.filter((q) => q.status === 'active').length;
  const ctxStats = useMemo(() => estimateContextTokens(state, pack), [state, pack]);

  const targetOptions = useMemo(() => {
    const opts: { id: string; label: string }[] = [
      { id: 'all', label: 'All' },
      { id: 'party', label: 'Party' },
    ];
    for (const id of state.partyIds) {
      const ent = state.entities[id];
      if (ent && !ent.isPlayer) opts.push({ id: ent.id, label: `@${ent.name}` });
    }
    for (const npc of node?.ambientNpcs ?? []) {
      opts.push({ id: npc.id, label: `@${npc.name.split(' ').at(-1) ?? npc.name}` });
    }
    return opts;
  }, [state.partyIds, state.entities, node]);

  const effectiveChatTargetId = targetOptions.some((o) => o.id === chatTargetId)
    ? chatTargetId
    : 'all';
  const effectiveChatTargetLabel =
    targetOptions.find((o) => o.id === effectiveChatTargetId)?.label ?? 'All';

  const showBattleStage =
    battleViewMode === 'stage' &&
    Boolean(state.combat?.active || isPlayingAnim || hasEndBanner || combatDefeat);

  // Automatically reopen Stage when a brand new fight starts
  useEffect(() => {
    if (activeEvent?.type === 'encounter_start') {
      dispatch({ type: 'SET_UI_PREFS', patch: { battleViewMode: 'stage' } });
    }
  }, [activeEvent?.id, activeEvent?.type, dispatch]);

  useEffect(() => {
    const el = feedContainerRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [state.feed.length, state.pendingRoll]);

  const playerSlot = state.combat?.turnOrder.find((s) => s.entityId === player?.id);
  const targetSlot = activeTargetId
    ? state.combat?.turnOrder.find((s) => s.entityId === activeTargetId)
    : undefined;
  const weaponRange = player ? getWeaponRange(player, pack) : 'Melee';
  const basicAttackInRange =
    !state.combat?.active ||
    !playerSlot ||
    !targetSlot ||
    canReachBand(weaponRange, playerSlot.band, targetSlot.band);

  const consumableInBag = state.inventory.find((entry) => {
    const def = getItemDef(pack, entry.itemId);
    return def?.consumableEffect?.usableInCombat && def.consumableEffect.healHp;
  });

  function cycleChatTarget() {
    const idx = targetOptions.findIndex((o) => o.id === effectiveChatTargetId);
    const next = targetOptions[(idx + 1) % targetOptions.length];
    if (next) setChatTargetId(next.id);
  }

  function handleSendInput(e: FormEvent) {
    e.preventDefault();
    if (!inputText.trim() || llmBusy) return;
    const text = inputText;
    setInputText('');
    void sendLlmTurn(text, effectiveChatTargetId);
  }

  function handleInspectSpeaker(speakerId: string) {
    const entity = state.entities[speakerId];
    if (entity) {
      setDrawer(entity.isPlayer ? 'character' : 'party');
      return;
    }
    const ambient = node?.ambientNpcs.find((a) => a.id === speakerId);
    if (ambient) {
      setInspectedAmbient(ambient);
      return;
    }
    const globalAmbient = allNodes.flatMap((n) => n.ambientNpcs).find((a) => a.id === speakerId);
    if (globalAmbient) {
      setInspectedAmbient(globalAmbient);
    }
  }

  function handleSaveToCodex(entry: FeedEntry) {
    const suggestedTitle = entry.speaker
      ? `${entry.speaker.name} — Note`
      : entry.text.split(/[.!?]/)[0].slice(0, 42).trim() || 'Saved Fact';
    setCodexPrefill({
      title: suggestedTitle,
      category: entry.speaker ? 'npc' : entry.kind === 'quest' ? 'rumor' : 'lore',
      summary: entry.text,
      keywords: [
        ...(entry.speaker ? [entry.speaker.name] : []),
        ...(node ? [node.name.split(' ')[0]] : []),
      ],
      linkedEntityIds: entry.speaker ? [entry.speaker.id] : [],
      visibility: 'player',
      pinned: false,
      sourceTurn: state.turnCount,
    });
    setDrawer('codex');
  }

  return (
    <div className="mx-auto flex h-dvh w-full max-w-2xl flex-col overflow-hidden bg-[#0f1117] text-slate-100">
      {/* Main occluded shell marked inert when full-screen JRPG Battle Stage is open */}
      <div
        className="flex h-full min-h-0 min-w-0 flex-col overflow-hidden"
        inert={showBattleStage || undefined}
        aria-hidden={showBattleStage}
      >
        {/* 1. Slim Top Pinned HUD */}
        <header className="pt-safe sticky top-0 z-20 shrink-0 border-b border-slate-800/90 bg-[#0f1117]/95 px-2.5 pb-2 backdrop-blur sm:px-3">
          <div className="flex min-w-0 items-center justify-between gap-1.5 text-[10px] sm:gap-2 sm:text-[11px]">
            <div className="flex min-w-0 shrink-0 items-center gap-1.5 whitespace-nowrap sm:gap-2">
              <span className="font-mono font-semibold text-rose-400">
                HP {player?.pools.hp ?? 0}/{player?.derived.max_hp ?? 0}
              </span>
              <span className="font-mono font-semibold text-sky-400">
                MP {player?.pools.mp ?? 0}/{player?.derived.max_mp ?? 0}
              </span>
              <span className="font-mono font-semibold text-amber-300">
                {state.currencies.gold ?? 0}g
              </span>
            </div>
            <div className="flex min-w-0 items-center gap-1 shrink sm:gap-1.5">
              <span className="shrink-0 rounded bg-slate-800 px-1 py-0.5 font-mono text-[9px] text-slate-300 sm:px-1.5 sm:text-[10px]">
                {formatClockShort(state.clock)}
              </span>
              <span className="min-w-0 max-w-[78px] truncate font-medium text-slate-200 sm:max-w-[180px]">
                {node?.name}
              </span>
              <button
                type="button"
                onClick={() => {
                  setSettingsSection('usage');
                  setDrawer('settings');
                }}
                className={`shrink-0 rounded-full border px-1.5 py-0.5 font-mono text-[9px] font-semibold ${
                  ctxStats.pct >= 80
                    ? 'border-rose-500/50 bg-rose-500/20 text-rose-200'
                    : ctxStats.pct >= 55
                      ? 'border-amber-500/50 bg-amber-500/20 text-amber-200'
                      : 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200'
                }`}
                title="Estimated context fill % (tap for Usage & Cache Dashboard)"
              >
                {ctxStats.pct}%
              </button>
              <button
                type="button"
                onClick={() => {
                  setSettingsSection('general');
                  setDrawer('settings');
                }}
                aria-label="Open Settings"
                className="shrink-0 rounded-full border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-[10px] text-slate-300 hover:bg-slate-800"
              >
                ⚙
              </button>
            </div>
          </div>

          <div className="mt-1.5 flex min-w-0 items-center justify-between gap-2">
            {/* Active Scene Avatar Strip: Party + NPCs currently in active node */}
            <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto py-0.5">
              {state.partyIds.map((id) => {
                const ent = state.entities[id];
                if (!ent) return null;
                const isTurn = activeTurnId === ent.id && state.combat?.active;
                const slot = state.combat?.turnOrder.find((s) => s.entityId === ent.id);
                const hpPct = Math.round((ent.pools.hp / Math.max(1, ent.derived.max_hp ?? 1)) * 100);
                return (
                  <button
                    key={ent.id}
                    type="button"
                    onClick={() => setDrawer(ent.isPlayer ? 'character' : 'party')}
                    className={`flex shrink-0 items-center gap-1.5 rounded-full border px-1.5 py-0.5 text-[10px] transition ${
                      isTurn
                        ? 'border-amber-400 bg-amber-500/15'
                        : ent.downed || ent.dead
                          ? 'border-rose-500/60 bg-rose-950/60'
                          : 'border-slate-800 bg-slate-900/90'
                    }`}
                  >
                    <PortraitFrame
                      entity={ent}
                      overrides={portraitOverrides}
                      variant="mini"
                      className="h-5 w-5 text-[10px]"
                    />
                    <span className="font-medium text-slate-100">{ent.name}</span>
                    <span className="font-mono text-slate-400">
                      {ent.dead ? 'RIP' : ent.downed ? 'DOWN' : `${hpPct}%`}
                    </span>
                    {slot && (
                      <span className="rounded bg-slate-800 px-1 text-[9px] text-slate-300">
                        {slot.band[0]}
                      </span>
                    )}
                  </button>
                );
              })}

              {!state.combat?.active &&
                node?.ambientNpcs.map((npc) => (
                  <button
                    key={npc.id}
                    type="button"
                    onClick={() => setInspectedAmbient(npc)}
                    className="flex shrink-0 items-center gap-1 rounded-full border border-dashed border-slate-700 bg-slate-900/60 px-1.5 py-0.5 text-[10px] text-slate-300 hover:border-indigo-400/70"
                    title={`Inspect ${npc.name}`}
                  >
                    <PortraitFrame
                      entity={{
                        id: npc.id,
                        name: npc.name,
                        role: 'NPC',
                        monogram: npc.name.slice(0, 1).toUpperCase(),
                        accentColor: '#94a3b8',
                      }}
                      overrides={portraitOverrides}
                      variant="mini"
                      className="h-5 w-5 text-[9px]"
                    />
                    <span>{npc.name.split(' ').at(-1) ?? npc.name}</span>
                  </button>
                ))}
            </div>

            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={() => dispatch({ type: 'SET_AUTO_ROLL', enabled: !state.autoRoll })}
                className={`rounded-full border px-2 py-0.5 text-[10px] font-medium transition ${
                  state.autoRoll
                    ? 'border-emerald-500/50 bg-emerald-500/20 text-emerald-200'
                    : 'border-slate-700 bg-slate-900 text-slate-400'
                }`}
                title="Toggle Auto-Roll vs Interactive Tap-to-Roll & Fast-Forward Stage"
              >
                {state.autoRoll ? 'Auto »' : 'Tap 🎲'}
              </button>
              <button
                type="button"
                disabled={!state.previousState}
                onClick={() => dispatch({ type: 'UNDO_LAST' })}
                className="rounded-full border border-slate-700 bg-slate-900 px-2 py-0.5 text-[10px] text-slate-300 disabled:opacity-30"
                title="Undo Last Turn (1-turn previousState)"
              >
                ↩
              </button>
            </div>
          </div>
        </header>

        {/* 2. Classic Feed Encounter Bar (shown when user toggles Stage -> Feed mid-fight) */}
        {state.combat?.active && battleViewMode === 'feed' && (
          <section className="space-y-2 border-b border-rose-500/30 bg-rose-950/20 px-3 py-2">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-semibold text-rose-300">
                ⚔ Round {state.combat.round} · {state.combat.encounterLabel}
              </span>
              <button
                type="button"
                onClick={() =>
                  dispatch({ type: 'SET_UI_PREFS', patch: { battleViewMode: 'stage' } })
                }
                className="rounded-full border border-amber-400/50 bg-amber-500/20 px-2.5 py-0.5 text-[10px] font-bold text-amber-200"
              >
                ⚔ Open Stage
              </button>
            </div>

            <div className="flex gap-2 overflow-x-auto pb-0.5">
              {livingEnemies.map((enemy) => {
                const slot = state.combat?.turnOrder.find((s) => s.entityId === enemy.id);
                const hpPct = Math.max(
                  0,
                  Math.round((enemy.pools.hp / Math.max(1, enemy.derived.max_hp ?? 1)) * 100),
                );
                const isSelected = enemy.id === activeTargetId;
                const threatRow = state.combat?.threat[enemy.id] ?? {};
                const topAggro = Object.entries(threatRow).sort((a, b) => b[1] - a[1])[0];
                const aggroName = topAggro ? state.entities[topAggro[0]]?.name : null;
                return (
                  <button
                    key={enemy.id}
                    type="button"
                    onClick={() => setSelectedTargetId(enemy.id)}
                    className={`min-w-[146px] rounded-xl border p-2 text-left transition ${
                      isSelected
                        ? 'border-amber-400 bg-slate-900 shadow'
                        : 'border-slate-800 bg-slate-900/70'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 text-[11px]">
                      <PortraitFrame
                        entity={enemy}
                        overrides={portraitOverrides}
                        variant="mini"
                        className="h-5 w-5 text-[9px]"
                      />
                      <span className="flex-1 truncate font-semibold text-white">{enemy.name}</span>
                      <span className="rounded bg-slate-800 px-1 text-[9px] text-slate-300">
                        {slot?.band}
                      </span>
                    </div>
                    <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                      <div
                        className="h-full bg-rose-500 transition-all"
                        style={{ width: `${hpPct}%` }}
                      />
                    </div>
                    <div className="mt-1 flex items-center justify-between text-[10px] text-slate-400">
                      <span>
                        {enemy.pools.hp}/{enemy.derived.max_hp}
                      </span>
                      {aggroName && <span className="text-amber-300/90">Aggro: {aggroName}</span>}
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* 3. Unified Single-Feed Timeline */}
        <main ref={feedContainerRef} className="min-h-0 flex-1 space-y-2 overflow-y-auto px-3 py-3">
          {state.feed.map((entry) => (
            <FeedMessage
              key={entry.id}
              entry={entry}
              speechStyle={speechStyle}
              portraitOverrides={portraitOverrides}
              onInspectSpeaker={handleInspectSpeaker}
              onSaveToCodex={handleSaveToCodex}
              onInspectRequest={(inspectorId) => {
                const rec = inspectorLogs.find((r) => r.id === inspectorId);
                if (rec) setInspectedRecord(rec);
              }}
            />
          ))}
        </main>

        {/* Hard Parse Failure Card (Retry | Edit Raw | Undo Turn) */}
        {llmFailure && (
          <div className="mx-3 mb-2 rounded-2xl border border-amber-500/50 bg-amber-950/75 p-3 space-y-2 text-xs">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="font-bold text-amber-200">⚠ AI Response Needs Attention</div>
                <div className="text-[10px] text-amber-100/80">{llmFailure.errorMessage}</div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setEditingRawText(null);
                  setLlmFailure(null);
                }}
                className="text-[10px] text-slate-300"
              >
                Dismiss
              </button>
            </div>
            {editingRawText !== null ? (
              <textarea
                rows={4}
                value={editingRawText}
                onChange={(e) => setEditingRawText(e.target.value)}
                className="w-full rounded-lg border border-amber-500/40 bg-slate-950 p-2 font-mono text-[10px] text-slate-100"
              />
            ) : llmFailure.rawOutput ? (
              <pre className="max-h-20 overflow-auto rounded-lg bg-slate-950/80 p-2 font-mono text-[10px] text-slate-300 whitespace-pre-wrap">
                {llmFailure.rawOutput}
              </pre>
            ) : null}
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setEditingRawText(null);
                  retryFailedLlmTurn();
                }}
                className="rounded-lg bg-amber-500 px-2.5 py-1 text-[11px] font-bold text-slate-950"
              >
                Retry
              </button>
              {editingRawText !== null ? (
                <button
                  type="button"
                  onClick={() => {
                    applyRawEditedLlmTurn(editingRawText);
                    setEditingRawText(null);
                  }}
                  className="rounded-lg bg-emerald-500 px-2.5 py-1 text-[11px] font-bold text-slate-950"
                >
                  Apply Edited JSON
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setEditingRawText(llmFailure.rawOutput)}
                  className="rounded-lg border border-slate-600 bg-slate-800 px-2.5 py-1 text-[11px] text-slate-100"
                >
                  Edit Raw
                </button>
              )}
              {state.previousState && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingRawText(null);
                    setLlmFailure(null);
                    dispatch({ type: 'UNDO_LAST' });
                  }}
                  className="rounded-lg border border-rose-500/40 bg-rose-500/15 px-2.5 py-1 text-[11px] text-rose-200"
                >
                  Undo Turn
                </button>
              )}
            </div>
          </div>
        )}

        {/* 4. Interactive Tap-to-Roll Card (Feed Mode) */}
        {!showBattleStage && state.pendingRoll && (
          <RollCard
            request={state.pendingRoll}
            onRoll={(adv, ids) => resolvePendingRoll(adv, ids)}
            onCancel={() => dispatch({ type: 'CANCEL_PENDING_ROLL' })}
          />
        )}

        {/* 5. Defeat Recovery Banner (Feed Mode) */}
        {!showBattleStage && combatDefeat && (
          <div className="mx-3 mb-2 flex items-center justify-between gap-2 rounded-2xl border border-rose-500/40 bg-rose-950/80 p-3">
            <div className="text-xs font-medium text-rose-100">
              Party defeated. Recover to town or undo last turn.
            </div>
            <button
              type="button"
              onClick={() => dispatch({ type: 'RESET_DEFEAT_TO_TOWN' })}
              className="rounded-xl bg-rose-500 px-3 py-1.5 text-xs font-bold text-slate-950"
            >
              Town (-10g)
            </button>
          </div>
        )}

        {/* 6. Hybrid Bottom Controls: Action Chips + Freeform Input + Bottom Sheet Tabs */}
        <footer className="pb-safe space-y-2 border-t border-slate-800 bg-[#11151f] px-3 pt-2">
          {!state.combat?.active && !state.pendingRoll && !combatDefeat && node && (
            <div className="flex flex-wrap gap-1.5">
              {node.encounterTable.length > 0 && (
                <button
                  type="button"
                  onClick={() => dispatch({ type: 'START_ENCOUNTER' })}
                  className="shrink-0 rounded-xl bg-rose-500 px-3 py-1.5 text-xs font-bold text-slate-950 active:scale-[0.98]"
                >
                  ⚔ Hunt / Fight
                </button>
              )}
              {node.gatherTableId && (
                <button
                  type="button"
                  onClick={() => dispatch({ type: 'GATHER' })}
                  className="shrink-0 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-200"
                >
                  🌿 Forage
                </button>
              )}
              {node.chestLootTableId && !state.nodeChestLooted[node.id] && (
                <button
                  type="button"
                  onClick={() => dispatch({ type: 'OPEN_CHEST' })}
                  className="shrink-0 rounded-xl border border-amber-400/50 bg-amber-500/20 px-3 py-1.5 text-xs font-semibold text-amber-200"
                >
                  🧰 Open Chest
                </button>
              )}
              {node.innCost !== undefined && (
                <button
                  type="button"
                  onClick={() => dispatch({ type: 'REST_INN' })}
                  className="shrink-0 rounded-xl border border-sky-500/40 bg-sky-500/15 px-3 py-1.5 text-xs font-semibold text-sky-200"
                >
                  🛏 Inn ({node.innCost}g)
                </button>
              )}
              {node.hasBountyBoard && (
                <button
                  type="button"
                  onClick={() => setDrawer('quests')}
                  className="shrink-0 rounded-xl border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-200"
                >
                  📜 Board{readyQuestCount ? ` (${readyQuestCount}!)` : ''}
                </button>
              )}
              {node.hasShop && (
                <button
                  type="button"
                  onClick={() => setDrawer('shop')}
                  className="shrink-0 rounded-xl border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-200"
                >
                  🛒 Shop / Craft
                </button>
              )}
              {node.ambientNpcs.map((npc) => (
                <button
                  key={npc.id}
                  type="button"
                  onClick={() => dispatch({ type: 'TALK_AMBIENT', npcId: npc.id })}
                  className="shrink-0 rounded-xl border border-slate-700 bg-slate-800/80 px-3 py-1.5 text-xs text-slate-200"
                >
                  💬 {npc.name.split(' ').at(-1) ?? npc.name}
                </button>
              ))}
              {node.exits.map((exit) => {
                const charted = isExitCharted(exit, state, pack);
                return (
                  <button
                    key={exit.toNodeId}
                    type="button"
                    onClick={() => {
                      if (!charted) {
                        setExpansionMsg(null);
                        requestOrExpandExit(exit);
                      } else {
                        dispatch({ type: 'TRAVEL', toNodeId: exit.toNodeId });
                      }
                    }}
                    className={`shrink-0 rounded-xl border px-3 py-1.5 text-xs font-medium ${
                      !charted
                        ? 'border-purple-500/40 bg-purple-500/10 text-purple-200'
                        : 'border-slate-700 bg-slate-800 text-slate-100'
                    }`}
                  >
                    → {exit.label} ({exit.travelMinutes}m)
                  </button>
                );
              })}
            </div>
          )}

          {!showBattleStage && playerCanAct && player && activeTargetId && (
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => dispatch({ type: 'COMBAT_ATTACK', targetId: activeTargetId })}
                className={`shrink-0 rounded-xl px-3 py-1.5 text-xs font-bold ${
                  basicAttackInRange
                    ? 'bg-amber-500 text-slate-950'
                    : 'border border-amber-500/40 bg-amber-500/10 text-amber-200'
                }`}
              >
                ⚔ Attack{!basicAttackInRange ? ' (Far!)' : ''}
              </button>
              {player.skillIds.map((sid) => {
                const skill = getSkillDef(pack, sid);
                if (!skill) return null;
                const cd = player.cooldowns[sid] ?? 0;
                const noMp = player.pools.mp < skill.mpCost;
                const targetId = skill.targetType === 'self' ? player.id : activeTargetId;
                return (
                  <button
                    key={sid}
                    type="button"
                    disabled={cd > 0 || noMp}
                    onClick={() => dispatch({ type: 'COMBAT_SKILL', skillId: sid, targetId })}
                    className="shrink-0 rounded-xl border border-sky-500/40 bg-sky-500/15 px-3 py-1.5 text-xs font-medium text-sky-100 disabled:opacity-35"
                  >
                    {skill.name}
                    {cd > 0 ? ` (${cd}t)` : ` ${skill.mpCost}MP`}
                  </button>
                );
              })}
              {consumableInBag && (
                <button
                  type="button"
                  onClick={() =>
                    dispatch({
                      type: 'USE_ITEM',
                      itemId: consumableInBag.itemId,
                      targetId: player.id,
                    })
                  }
                  className="shrink-0 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-medium text-emerald-200"
                >
                  🧪 Potion ({consumableInBag.qty})
                </button>
              )}
              <button
                type="button"
                onClick={() => dispatch({ type: 'COMBAT_GUARD' })}
                className="shrink-0 rounded-xl border border-blue-500/40 bg-blue-500/15 px-3 py-1.5 text-xs font-medium text-blue-200"
              >
                🛡 Guard
              </button>
              {playerSlot && playerSlot.band !== 'Melee' && (
                <button
                  type="button"
                  onClick={() => dispatch({ type: 'COMBAT_MOVE', direction: 'advance' })}
                  className="shrink-0 rounded-xl border border-slate-600 bg-slate-800 px-3 py-1.5 text-xs text-slate-100"
                >
                  ↑ Advance
                </button>
              )}
              {playerSlot && playerSlot.band !== 'Far' && (
                <button
                  type="button"
                  onClick={() => dispatch({ type: 'COMBAT_MOVE', direction: 'retreat' })}
                  className="shrink-0 rounded-xl border border-slate-600 bg-slate-800 px-3 py-1.5 text-xs text-slate-100"
                >
                  ↓ Retreat
                </button>
              )}
              <button
                type="button"
                onClick={() => dispatch({ type: 'COMBAT_FLEE' })}
                className="shrink-0 rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-300"
              >
                Flee
              </button>
            </div>
          )}

          {/* Freeform Text Input + Targeting Pill (All | Party | @NPC) */}
          <form onSubmit={handleSendInput} className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={cycleChatTarget}
              className="shrink-0 rounded-xl border border-indigo-500/40 bg-indigo-500/15 px-2.5 py-2 text-[11px] font-semibold text-indigo-200 hover:bg-indigo-500/25"
              title="Tap to cycle target (All | Party | @NPC)"
            >
              {effectiveChatTargetLabel}
            </button>
            <input
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              disabled={llmBusy}
              placeholder={
                llmBusy
                  ? `Waiting for ${mainProfile.name}...`
                  : llmReady
                    ? `Action or RP to ${effectiveChatTargetLabel} (${mainProfile.model})...`
                    : `Say or note something (${effectiveChatTargetLabel}, offline)...`
              }
              className="min-w-0 flex-1 rounded-xl border border-slate-700/90 bg-slate-950/90 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-amber-400/70 focus:outline-none disabled:opacity-60"
            />
            <button
              type="submit"
              disabled={!inputText.trim() || llmBusy}
              className="shrink-0 rounded-xl bg-indigo-500 px-3 py-2 text-xs font-bold text-white disabled:opacity-35"
            >
              {llmBusy ? '...' : 'Send'}
            </button>
          </form>

          {/* 6-Tab Bottom Sheet Navigation */}
          <nav className="grid grid-cols-6 gap-1 border-t border-slate-800/80 pt-1 text-[10px]">
            <button
              type="button"
              onClick={() => setDrawer('character')}
              className="rounded-lg bg-slate-900 py-1.5 font-medium text-slate-300 hover:bg-slate-800"
            >
              Char
            </button>
            <button
              type="button"
              onClick={() => setDrawer('party')}
              className="rounded-lg bg-slate-900 py-1.5 font-medium text-slate-300 hover:bg-slate-800"
            >
              Party
            </button>
            <button
              type="button"
              onClick={() => setDrawer('bag')}
              className="rounded-lg bg-slate-900 py-1.5 font-medium text-slate-300 hover:bg-slate-800"
            >
              Bag
            </button>
            <button
              type="button"
              onClick={() => setDrawer('quests')}
              className="rounded-lg bg-slate-900 py-1.5 font-medium text-slate-300 hover:bg-slate-800"
            >
              Quests{readyQuestCount ? `★` : activeQuestCount ? `(${activeQuestCount})` : ''}
            </button>
            <button
              type="button"
              onClick={() => setDrawer('codex')}
              className="rounded-lg bg-slate-900 py-1.5 font-medium text-slate-300 hover:bg-slate-800"
            >
              Codex
            </button>
            <button
              type="button"
              onClick={() => setDrawer('map')}
              className="rounded-lg bg-slate-900 py-1.5 font-medium text-slate-300 hover:bg-slate-800"
            >
              Map
            </button>
          </nav>
        </footer>
      </div>

      {/* JRPG Battle Stage Overlay Window */}
      {showBattleStage && (
        <BattleStage
          state={state}
          pack={pack}
          node={node}
          activeEvent={activeEvent}
          isPlayingAnim={isPlayingAnim}
          isFastForward={state.autoRoll}
          selectedTargetId={activeTargetId}
          onSelectTarget={setSelectedTargetId}
          onSkipAnim={skipAnimations}
          onCloseToFeed={() =>
            dispatch({ type: 'SET_UI_PREFS', patch: { battleViewMode: 'feed' } })
          }
          onDismissEndBanner={dismissEndBanner}
          dispatch={dispatch}
          fallbackEnemies={lastEnemies}
          fallbackTurnOrder={lastTurnOrder}
        />
      )}

      {/* Ambient NPC Quick Inspect Modal (from Avatar Strip or Inline Speaker Badge) */}
      {inspectedAmbient && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-black/65 p-4 backdrop-blur-[2px]"
          onClick={() => setInspectedAmbient(null)}
        >
          <div
            className="w-full max-w-xs space-y-3 rounded-3xl border border-slate-700 bg-[#121620] p-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3">
              <div className="w-[72px] shrink-0">
                <PortraitFrame
                  entity={{
                    id: inspectedAmbient.id,
                    name: inspectedAmbient.name,
                    role: 'NPC',
                    monogram: inspectedAmbient.name.slice(0, 1).toUpperCase(),
                    accentColor: '#94a3b8',
                  }}
                  overrides={portraitOverrides}
                  variant="stage"
                />
              </div>
              <div className="min-w-0 space-y-1">
                <div className="text-sm font-bold text-white">{inspectedAmbient.name}</div>
                <span className="inline-block rounded-full border border-slate-600 bg-slate-800 px-2 py-0.5 text-[10px] text-slate-300">
                  Ambient NPC
                </span>
                <p className="text-[11px] leading-snug text-slate-300">{inspectedAmbient.blurb}</p>
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => {
                  dispatch({ type: 'TALK_AMBIENT', npcId: inspectedAmbient.id });
                  setInspectedAmbient(null);
                }}
                className="flex-1 rounded-xl bg-amber-500 py-2 text-xs font-bold text-slate-950"
              >
                💬 Talk
              </button>
              <button
                type="button"
                onClick={() => {
                  setChatTargetId(inspectedAmbient.id);
                  setInspectedAmbient(null);
                }}
                className="rounded-xl border border-indigo-500/40 bg-indigo-500/15 px-3 py-2 text-xs font-semibold text-indigo-200"
              >
                @Target
              </button>
              <button
                type="button"
                onClick={() => {
                  setPortraitTarget({
                    targetKind: 'ambient',
                    targetId: inspectedAmbient.id,
                    name: inspectedAmbient.name,
                    role: 'NPC',
                    monogram: inspectedAmbient.name.slice(0, 1).toUpperCase(),
                    accentColor: '#94a3b8',
                  });
                  setInspectedAmbient(null);
                }}
                className="rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs text-slate-200"
              >
                📷 Photo
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Fog-of-War Edge Expansion Modal */}
      {pendingExpansion && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-[2px]"
          onClick={() => setPendingExpansion(null)}
        >
          <div
            className="w-full max-w-sm space-y-3 rounded-3xl border border-purple-500/50 bg-[#121620] p-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div>
              <div className="text-[10px] font-bold uppercase tracking-wider text-purple-300">
                Fog-of-War Edge Expansion
              </div>
              <h3 className="text-sm font-bold text-white">{pendingExpansion.label}</h3>
            </div>
            <p className="text-xs text-slate-300">
              {pendingExpansion.rumorHook ??
                'This exit is uncharted. Generate a persistent room matching the world schema and save it permanently.'}
            </p>
            {expansionMsg && (
              <div className="rounded-lg bg-rose-950/60 border border-rose-500/40 px-2.5 py-1.5 text-[11px] text-rose-200">
                {expansionMsg}
              </div>
            )}
            <div className="flex gap-2">
              <button
                type="button"
                disabled={llmBusy}
                onClick={async () => {
                  const res = await expandUnchartedExit('llm');
                  if (!res.ok) setExpansionMsg(res.message);
                }}
                className="flex-1 rounded-xl bg-purple-500 py-2 text-xs font-bold text-white disabled:opacity-40"
              >
                {llmBusy ? 'Expanding...' : 'Expand w/ AI'}
              </button>
              <button
                type="button"
                onClick={async () => {
                  const res = await expandUnchartedExit('offline');
                  if (!res.ok) setExpansionMsg(res.message);
                }}
                className="rounded-xl border border-slate-600 bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-100"
              >
                Offline
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Compaction Sweep Review Gate */}
      <CompactionModal
        draft={compactionDraft}
        onCancel={() => setCompactionDraft(null)}
        onConfirm={(finalDraft) => void confirmCompaction(finalDraft)}
      />

      {/* Bottom Sheet Drawers */}
      <DrawerSheet
        tab={drawer}
        settingsSection={settingsSection}
        onChangeSettingsSection={setSettingsSection}
        onClose={() => setDrawer(null)}
        onSwitchTab={setDrawer}
        state={state}
        ruleset={ruleset}
        pack={pack}
        dispatch={dispatch}
        onOpenPortrait={setPortraitTarget}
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
        onRecruitCompanion={recruitCompanion}
        onRequestCompact={generateCompactionDraft}
        rollingBackups={rollingBackups}
        savedCopies={savedCopies}
        onExportZip={exportZipBundle}
        onImportZip={importZipBundle}
        onSaveManualCopy={saveManualCopy}
        onRestoreBackup={restoreBackupSnapshot}
        llmBusy={llmBusy}
      />

      {/* Raw Request & Cache Inspector */}
      <RequestInspectorModal
        record={inspectedRecord}
        onClose={() => setInspectedRecord(null)}
      />

      {/* Global WebP Portrait Uploader / Vault Picker */}
      <PortraitUploader
        target={portraitTarget}
        overrides={portraitOverrides}
        onClose={() => setPortraitTarget(null)}
        onAssign={(portraitId, fit) => {
          if (!portraitTarget) return;
          dispatch({
            type: 'SET_PORTRAIT',
            targetKind: portraitTarget.targetKind,
            targetId: portraitTarget.targetId,
            portraitId,
            fit,
          });
        }}
      />
    </div>
  );
}

export default App;
