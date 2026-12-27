import { CSSProperties, useMemo } from 'react';
import {
  canReachBand,
  GameAction,
  getItemDef,
  getSkillDef,
  getWeaponRange,
} from '../engine';
import {
  ActiveStatus,
  CombatAnimEvent,
  CombatVisualElement,
  Entity,
  FeedEntry,
  GameState,
  PortraitRef,
  WorldNode,
  WorldPack,
} from '../types/game';
import { PortraitFrame } from './PortraitFrame';
import { RollCard } from './RollCard';

interface BattleStageProps {
  state: GameState;
  pack: WorldPack;
  node?: WorldNode;
  activeEvent: CombatAnimEvent | null;
  isPlayingAnim: boolean;
  isFastForward: boolean;
  selectedTargetId: string | null;
  onSelectTarget: (id: string) => void;
  onSkipAnim: () => void;
  onCloseToFeed: () => void;
  onDismissEndBanner: () => void;
  dispatch: (action: GameAction) => void;
  fallbackEnemies: Record<string, Entity>;
  fallbackTurnOrder: { entityId: string; band: 'Melee' | 'Close' | 'Far'; team: 'party' | 'enemy' }[];
}

function getElementColors(el: CombatVisualElement): { primary: string; glow: string } {
  switch (el) {
    case 'radiant':
      return { primary: '#fde047', glow: 'rgba(253,224,71,0.75)' };
    case 'acid':
      return { primary: '#84cc16', glow: 'rgba(132,204,22,0.75)' };
    case 'heal':
      return { primary: '#34d399', glow: 'rgba(52,211,153,0.75)' };
    case 'shield':
      return { primary: '#60a5fa', glow: 'rgba(96,165,250,0.75)' };
    case 'buff':
      return { primary: '#fbbf24', glow: 'rgba(251,191,36,0.7)' };
    case 'debuff':
      return { primary: '#c084fc', glow: 'rgba(192,132,252,0.7)' };
    default:
      return { primary: '#f8fafc', glow: 'rgba(248,250,252,0.8)' };
  }
}

function getZoneBackdrop(nodeType?: WorldNode['nodeType']): { bg: string; moteColor: string; floorColor: string } {
  if (nodeType === 'dungeon') {
    return {
      bg: 'radial-gradient(circle at 50% 18%, rgba(16,185,129,0.22), rgba(15,23,42,0.94) 56%, #050811 100%)',
      moteColor: 'rgba(110,231,183,0.55)',
      floorColor: 'linear-gradient(180deg, rgba(16,185,129,0.06) 0%, rgba(2,6,23,0.72) 100%)',
    };
  }
  if (nodeType === 'field') {
    return {
      bg: 'radial-gradient(circle at 50% 10%, rgba(251,191,36,0.24), rgba(20,38,34,0.92) 52%, #070d0e 100%)',
      moteColor: 'rgba(253,230,138,0.65)',
      floorColor: 'linear-gradient(180deg, rgba(132,204,22,0.08) 0%, rgba(6,12,10,0.78) 100%)',
    };
  }
  return {
    bg: 'radial-gradient(circle at 50% 15%, rgba(245,158,11,0.20), rgba(15,23,42,0.95) 55%, #070a12 100%)',
    moteColor: 'rgba(251,191,36,0.55)',
    floorColor: 'linear-gradient(180deg, rgba(245,158,11,0.06) 0%, rgba(2,6,23,0.75) 100%)',
  };
}

function getStatusShortLabel(status: ActiveStatus): string {
  switch (status.key) {
    case 'poisoned':
      return 'Poison';
    case 'guarding':
      return 'Guard';
    case 'taunted':
      return 'Taunt';
    case 'blessed':
      return 'Bless';
    case 'weakened':
      return 'Weak';
    case 'stunned':
      return 'Stun';
    case 'regen':
      return 'Renew';
    case 'downed':
      return 'Down';
    default:
      return status.label;
  }
}

function getStatusPillStyle(key: string): string {
  switch (key) {
    case 'taunted':
      return 'bg-orange-500/25 border-orange-400/60 text-orange-200';
    case 'guarding':
      return 'bg-blue-500/25 border-blue-400/60 text-blue-200';
    case 'poisoned':
      return 'bg-lime-500/25 border-lime-400/60 text-lime-200';
    case 'regen':
      return 'bg-emerald-500/25 border-emerald-400/60 text-emerald-200';
    case 'blessed':
      return 'bg-amber-400/25 border-amber-300/60 text-amber-100';
    case 'weakened':
      return 'bg-purple-500/25 border-purple-400/60 text-purple-200';
    case 'downed':
      return 'bg-rose-600/35 border-rose-400/70 text-rose-100';
    default:
      return 'bg-slate-700/60 border-slate-500/50 text-slate-200';
  }
}

function getBandShiftClass(band: 'Melee' | 'Close' | 'Far', side: 'party' | 'enemy'): string {
  if (side === 'party') {
    if (band === 'Melee') return 'translate-x-5 sm:translate-x-10';
    if (band === 'Close') return 'translate-x-2.5 sm:translate-x-5';
    return 'translate-x-0';
  }
  if (band === 'Melee') return '-translate-x-5 sm:-translate-x-10';
  if (band === 'Close') return '-translate-x-2.5 sm:-translate-x-5';
  return 'translate-x-0';
}

function getRecentDiceOrCombatFeed(feed: FeedEntry[]): FeedEntry | undefined {
  for (let i = feed.length - 1; i >= 0; i--) {
    if (feed[i].kind === 'dice' || feed[i].kind === 'combat' || feed[i].kind === 'loot' || feed[i].kind === 'quest') {
      return feed[i];
    }
  }
  return feed[feed.length - 1];
}

function BattlerCard({
  entity,
  portraitOverrides,
  side,
  hp,
  mp,
  downed,
  dead,
  statuses,
  band,
  isActing,
  isTurnOwner,
  isTargetSelected,
  isHitTarget,
  event,
  aggroName,
  onClick,
}: {
  entity: Entity;
  portraitOverrides: Record<string, PortraitRef>;
  side: 'party' | 'enemy';
  hp: number;
  mp?: number;
  downed: boolean;
  dead: boolean;
  statuses: ActiveStatus[];
  band: 'Melee' | 'Close' | 'Far';
  isActing: boolean;
  isTurnOwner: boolean;
  isTargetSelected: boolean;
  isHitTarget: boolean;
  event: CombatAnimEvent | null;
  aggroName?: string | null;
  onClick?: () => void;
}) {
  const maxHp = Math.max(1, entity.derived.max_hp ?? 1);
  const maxMp = Math.max(1, entity.derived.max_mp ?? 1);
  const hpPct = Math.max(0, Math.min(100, Math.round((hp / maxHp) * 100)));
  const mpPct = mp !== undefined ? Math.max(0, Math.min(100, Math.round((mp / maxMp) * 100))) : 0;

  const isAttackEvent =
    event && (event.type === 'attack' || event.type === 'skill') && event.hit !== undefined;
  const shouldLunge =
    isActing &&
    isAttackEvent &&
    !event?.isRanged &&
    event?.type !== 'heal' &&
    event?.type !== 'buff';
  const shouldCast =
    isActing &&
    event &&
    (event.isRanged ||
      event.type === 'heal' ||
      event.type === 'buff' ||
      event.type === 'guard');
  const shouldShake =
    isHitTarget &&
    event &&
    (event.type === 'attack' || event.type === 'skill' || event.type === 'dot') &&
    event.hit !== false &&
    Boolean(event.value && event.value > 0);
  const showHealPillar =
    isHitTarget &&
    event &&
    (event.type === 'heal' || event.type === 'hot' || (event.type === 'death_save' && event.hit));
  const showShieldRing =
    isHitTarget &&
    event &&
    (event.type === 'guard' || event.type === 'buff' || event.statusKey === 'taunted' || event.statusKey === 'guarding');
  const showSlash =
    shouldShake && event && !event.isRanged && event.element === 'physical';

  const colors = event ? getElementColors(event.element) : { primary: '#fbbf24', glow: 'rgba(251,191,36,0.6)' };

  const statusAura = statuses.some((s) => s.key === 'guarding')
    ? 'shadow-[0_0_16px_rgba(96,165,250,0.45)]'
    : statuses.some((s) => s.key === 'blessed')
      ? 'shadow-[0_0_16px_rgba(253,224,71,0.45)]'
      : statuses.some((s) => s.key === 'taunted')
        ? 'shadow-[0_0_16px_rgba(249,115,22,0.5)]'
        : statuses.some((s) => s.key === 'poisoned')
          ? 'shadow-[0_0_16px_rgba(132,204,22,0.42)]'
          : '';

  const motionClass = shouldLunge
    ? side === 'party'
      ? 'anim-lunge-right'
      : 'anim-lunge-left'
    : shouldCast
      ? 'anim-cast-pulse'
      : shouldShake
        ? 'anim-hit-shake'
        : '';

  const floatText = (() => {
    if (!isHitTarget || !event) return null;
    if (event.type === 'dot') return { text: `-${event.value ?? 0}`, color: 'text-lime-300' };
    if (event.type === 'hot' || event.type === 'heal') {
      return { text: event.value ? `+${event.value} HP` : event.statusLabel ?? 'HEAL', color: 'text-emerald-300' };
    }
    if (event.type === 'guard') return { text: 'GUARD', color: 'text-sky-300' };
    if (event.type === 'buff') return { text: event.statusLabel?.toUpperCase() ?? 'BUFF', color: 'text-amber-200' };
    if (event.type === 'move') return { text: event.label.toUpperCase(), color: 'text-slate-100' };
    if (event.type === 'attack' || event.type === 'skill') {
      if (event.hit === false) return { text: 'MISS', color: 'text-slate-300' };
      if (event.value) {
        return {
          text: `${event.crit ? 'CRIT ' : ''}-${event.value}`,
          color: event.crit ? 'text-amber-300' : 'text-rose-300',
        };
      }
      if (event.statusLabel) return { text: `${event.statusLabel.toUpperCase()}!`, color: 'text-orange-300' };
    }
    return null;
  })();

  return (
    <div
      className={`relative flex flex-col items-center transition-transform duration-300 ${getBandShiftClass(band, side)} ${dead ? 'opacity-30 grayscale scale-95' : ''}`}
    >
      {/* Grounded stage shadow & active turn spotlight pool */}
      <div
        className={`pointer-events-none absolute -bottom-1.5 h-3.5 w-[88%] rounded-full blur-[2px] transition ${
          isTurnOwner && !dead
            ? 'bg-amber-400/55 anim-turn-glow'
            : isTargetSelected && !dead
              ? 'bg-rose-500/45'
              : 'bg-black/60'
        }`}
      />

      <button
        type="button"
        disabled={side === 'party' || dead}
        onClick={onClick}
        key={`${entity.id}-${isActing || isHitTarget ? event?.id ?? 'idle' : 'idle'}`}
        className={`relative w-[84px] sm:w-[104px] rounded-2xl border p-1 text-left transition ${motionClass} ${statusAura} ${
          isTurnOwner && !dead
            ? 'border-amber-300/90 bg-slate-900/95 ring-2 ring-amber-400/45'
            : isTargetSelected && !dead
              ? 'border-rose-400/90 bg-slate-900/95 ring-2 ring-rose-500/45'
              : downed
                ? 'border-rose-600/70 bg-rose-950/75'
                : 'border-slate-700/80 bg-slate-950/80'
        } ${side === 'enemy' && !dead ? 'cursor-pointer active:scale-[0.97]' : 'cursor-default'}`}
      >
        {/* Active Turn Indicator Pill */}
        {isTurnOwner && !dead && (
          <div className="pointer-events-none absolute -top-2.5 left-1/2 z-20 -translate-x-1/2 whitespace-nowrap rounded-full border border-amber-300/80 bg-amber-500 px-1.5 py-px text-[8px] font-black uppercase tracking-wider text-slate-950 shadow">
            {entity.isPlayer ? 'YOUR TURN' : 'ACTING'}
          </div>
        )}

        {/* Selected Target Reticle Brackets */}
        {isTargetSelected && !dead && side === 'enemy' && (
          <div className="pointer-events-none absolute -inset-1 z-20">
            <span className="absolute left-0 top-0 h-2.5 w-2.5 rounded-tl-md border-l-2 border-t-2 border-rose-400" />
            <span className="absolute right-0 top-0 h-2.5 w-2.5 rounded-tr-md border-r-2 border-t-2 border-rose-400" />
            <span className="absolute bottom-0 left-0 h-2.5 w-2.5 rounded-bl-md border-b-2 border-l-2 border-rose-400" />
            <span className="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-br-md border-b-2 border-r-2 border-rose-400" />
          </div>
        )}

        {/* Portrait Frame (ready for uploaded WebP NPC/Companion/Monster art) */}
        <div className="relative overflow-hidden rounded-xl">
          <PortraitFrame
            entity={entity}
            overrides={portraitOverrides}
            variant="stage"
            flipX={false}
          />

          {/* Range Band Corner Tag */}
          <span className="pointer-events-none absolute left-1 top-1 rounded bg-black/65 px-1 py-px text-[8px] font-bold uppercase text-slate-200 backdrop-blur-[1px]">
            {band[0]}
          </span>

          {/* Impact VFX overlays */}
          {showHealPillar && (
            <div
              className="pointer-events-none absolute inset-0 anim-heal-pillar"
              style={{
                background: 'linear-gradient(180deg, rgba(52,211,153,0.1) 0%, rgba(52,211,153,0.75) 55%, rgba(253,224,71,0.5) 100%)',
              }}
            />
          )}
          {showShieldRing && (
            <div
              className="pointer-events-none absolute inset-2 rounded-full border-2 anim-shield-ring"
              style={{ borderColor: colors.primary, boxShadow: `0 0 12px ${colors.glow}` }}
            />
          )}
          {showSlash && (
            <div
              className="pointer-events-none absolute left-1/2 top-1/2 h-1 w-[130%] -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow-[0_0_14px_#fff] anim-slash-flash"
            />
          )}

          {/* Name Overlay inside bottom scrim for crisp alignment */}
          <div className="pointer-events-none absolute inset-x-1 bottom-0.5 flex items-end justify-between gap-1">
            <span className="truncate text-[10px] font-bold text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]">
              {entity.name}
            </span>
            {dead && (
              <span className="rounded bg-black/80 px-1 text-[8px] font-bold text-rose-400">KO</span>
            )}
            {downed && !dead && (
              <span className="rounded bg-rose-600/90 px-1 text-[8px] font-bold text-white">DOWN</span>
            )}
          </div>
        </div>

        {/* Bars */}
        <div className="mt-1 space-y-0.5 px-0.5">
          <div className="flex items-center justify-between text-[9px] font-mono leading-none text-slate-300">
            <span>{dead ? '0' : hp}/{maxHp}</span>
            {side === 'enemy' && aggroName && !dead && (
              <span className="truncate max-w-[44px] text-amber-300 font-sans font-semibold">
                {aggroName}
              </span>
            )}
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
            <div
              className={`h-full transition-all duration-300 ${side === 'party' ? (hpPct < 35 ? 'bg-rose-500' : 'bg-emerald-400') : 'bg-rose-500'}`}
              style={{ width: `${hpPct}%` }}
            />
          </div>
          {side === 'party' && mp !== undefined && (
            <div className="h-1 w-full overflow-hidden rounded-full bg-slate-800/90">
              <div
                className="h-full bg-sky-400 transition-all duration-300"
                style={{ width: `${mpPct}%` }}
              />
            </div>
          )}
        </div>

        {/* Active Status Pills */}
        {statuses.length > 0 && (
          <div className="mt-1 flex flex-wrap gap-0.5 px-0.5">
            {statuses.slice(0, 2).map((st) => (
              <span
                key={st.key}
                className={`rounded border px-1 py-px text-[8px] font-semibold leading-none ${getStatusPillStyle(st.key)}`}
              >
                {getStatusShortLabel(st)} {st.key === 'downed' ? '' : st.remaining}
              </span>
            ))}
          </div>
        )}
      </button>

      {/* Floating Damage / Heal / Status Pop */}
      {floatText && (
        <div
          key={`pop-${event?.id}`}
          className={`pointer-events-none absolute left-1/2 top-2 z-30 whitespace-nowrap font-black tracking-tight drop-shadow-[0_2px_4px_rgba(0,0,0,0.95)] anim-float-pop ${
            event?.crit ? 'text-lg' : 'text-sm'
          } ${floatText.color}`}
        >
          {floatText.text}
        </div>
      )}
    </div>
  );
}

export function BattleStage({
  state,
  pack,
  node,
  activeEvent,
  isPlayingAnim,
  isFastForward,
  selectedTargetId,
  onSelectTarget,
  onSkipAnim,
  onCloseToFeed,
  onDismissEndBanner,
  dispatch,
  fallbackEnemies,
  fallbackTurnOrder,
}: BattleStageProps) {
  const player = state.partyIds.map((id) => state.entities[id]).find((e) => e?.isPlayer);
  const snap = activeEvent?.snapshot;

  const enemiesRecord = state.combat?.enemies ?? fallbackEnemies;
  const enemyList = useMemo(() => Object.values(enemiesRecord), [enemiesRecord]);
  const turnOrder = state.combat?.turnOrder ?? fallbackTurnOrder;

  const livingEnemies = enemyList.filter((e) => !(snap ? snap.enemyDead[e.id] : e.dead));
  const activeTargetId =
    selectedTargetId && livingEnemies.some((e) => e.id === selectedTargetId)
      ? selectedTargetId
      : livingEnemies[0]?.id ?? null;

  const currentRound = snap?.round ?? state.combat?.round ?? 1;
  const encounterLabel = state.combat?.encounterLabel ?? (activeEvent?.type === 'victory' ? 'Encounter Cleared' : 'Battle');
  const isVictory = activeEvent?.type === 'victory';
  const isDefeat = activeEvent?.type === 'defeat' || Boolean(state.combat && !state.combat.active && state.combat.lastOutcome === 'defeat');

  const trueTurnOwnerId = state.combat?.active
    ? state.combat.turnOrder[state.combat.activeIndex]?.entityId ?? null
    : null;
  const visualTurnOwnerId = isPlayingAnim && activeEvent?.actorId
    ? activeEvent.actorId
    : trueTurnOwnerId;

  const playerCanAct = Boolean(
    state.combat?.active &&
      !isPlayingAnim &&
      !state.pendingRoll &&
      player &&
      trueTurnOwnerId === player.id,
  );

  const playerBand =
    snap?.bands[player?.id ?? ''] ??
    turnOrder.find((s) => s.entityId === player?.id)?.band ??
    player?.defaultBand ??
    'Melee';
  const targetBand = activeTargetId
    ? snap?.bands[activeTargetId] ??
      turnOrder.find((s) => s.entityId === activeTargetId)?.band ??
      'Melee'
    : 'Melee';
  const weaponRange = player ? getWeaponRange(player, pack) : 'Melee';
  const basicAttackInRange =
    !activeTargetId || canReachBand(weaponRange, playerBand, targetBand);

  const consumableInBag = state.inventory.find((entry) => {
    const def = getItemDef(pack, entry.itemId);
    return def?.consumableEffect?.usableInCombat && def.consumableEffect.healHp;
  });

  const backdrop = getZoneBackdrop(node?.nodeType);
  const beamColors = activeEvent ? getElementColors(activeEvent.element) : null;
  const showBeam =
    Boolean(activeEvent?.isRanged) &&
    activeEvent &&
    (activeEvent.type === 'attack' || activeEvent.type === 'skill') &&
    activeEvent.targetIds.length > 0;
  const arenaShake =
    Boolean(activeEvent?.crit && (activeEvent.type === 'attack' || activeEvent.type === 'skill')) &&
    isPlayingAnim;

  const animVars: CSSProperties = isFastForward
    ? ({ '--jrpg-dur': '230ms', '--jrpg-pop-dur': '420ms' } as CSSProperties)
    : ({ '--jrpg-dur': '520ms', '--jrpg-pop-dur': '900ms' } as CSSProperties);

  const latestFeed = getRecentDiceOrCombatFeed(state.feed);

  return (
    <div
      className="fixed inset-0 z-30 mx-auto flex h-dvh w-full max-w-2xl flex-col overflow-hidden bg-[#080b12] text-slate-100 anim-stage-in"
      style={animVars}
    >
      {/* Top JRPG Header + Initiative Ribbon */}
      <header className="pt-safe shrink-0 border-b border-slate-800/90 bg-slate-950/95 px-3 pb-2 backdrop-blur">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-black uppercase tracking-wider text-rose-400">
                ⚔ Round {currentRound}
              </span>
              <span className="truncate text-xs font-semibold text-white">{encounterLabel}</span>
              {isFastForward && isPlayingAnim && (
                <span className="rounded-full border border-emerald-400/50 bg-emerald-500/20 px-1.5 py-px text-[9px] font-bold text-emerald-200">
                  » 3×
                </span>
              )}
            </div>
            <div className="text-[10px] text-slate-400">{node?.name}</div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              onClick={() => dispatch({ type: 'SET_AUTO_ROLL', enabled: !state.autoRoll })}
              className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold transition ${
                state.autoRoll
                  ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-200'
                  : 'border-slate-700 bg-slate-900 text-slate-300'
              }`}
              title="Toggle Auto-Roll (Fast-Forward Battle)"
            >
              {state.autoRoll ? 'Auto »' : 'Tap 🎲'}
            </button>
            <button
              onClick={onCloseToFeed}
              className="rounded-full border border-slate-700 bg-slate-900 px-2 py-0.5 text-[10px] text-slate-300 hover:bg-slate-800"
              title="Switch to Classic Feed View"
            >
              Feed
            </button>
            <button
              disabled={!state.previousState}
              onClick={() => {
                onSkipAnim();
                dispatch({ type: 'UNDO_LAST' });
              }}
              className="rounded-full border border-slate-700 bg-slate-900 px-2 py-0.5 text-[10px] text-slate-300 disabled:opacity-30"
            >
              ↩
            </button>
          </div>
        </div>

        {/* Turn Order Mini-Portrait Queue */}
        <div className="mt-1.5 flex items-center gap-1.5 overflow-x-auto pb-0.5">
          <span className="shrink-0 text-[9px] font-bold uppercase tracking-wider text-slate-500">
            Turn
          </span>
          {turnOrder.map((slot) => {
            const ent = state.entities[slot.entityId] ?? enemiesRecord[slot.entityId];
            if (!ent) return null;
            const dead = snap
              ? slot.team === 'enemy'
                ? snap.enemyDead[ent.id]
                : snap.partyDead[ent.id]
              : ent.dead;
            const isCurrent = visualTurnOwnerId === ent.id && !dead;
            return (
              <div
                key={slot.entityId}
                className={`flex items-center gap-1 rounded-full border p-0.5 pr-1.5 text-[9px] shrink-0 transition ${
                  isCurrent
                    ? 'border-amber-300 bg-amber-500/20 text-amber-100 scale-105'
                    : dead
                      ? 'border-slate-800 bg-slate-950/60 opacity-35'
                      : slot.team === 'enemy'
                        ? 'border-rose-500/35 bg-rose-950/35 text-rose-200'
                        : 'border-slate-700 bg-slate-900 text-slate-200'
                }`}
              >
                <PortraitFrame
                  entity={ent}
                  overrides={state.portraitOverrides}
                  variant="mini"
                  className="h-5 w-5 text-[9px]"
                />
                <span className="font-semibold max-w-[54px] truncate">{ent.name.split(' ')[0]}</span>
              </div>
            );
          })}
        </div>
      </header>

      {/* Main Parallel JRPG Arena */}
      <main
        key={arenaShake ? `shake-${activeEvent?.id}` : 'arena'}
        className={`relative flex min-h-0 flex-1 flex-col justify-between overflow-hidden px-3 py-3 ${arenaShake ? 'anim-arena-shake' : ''}`}
        style={{ background: backdrop.bg }}
      >
        {/* Ambient floating dust / lichen motes */}
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          {[14, 28, 46, 62, 77, 89].map((leftPct, i) => (
            <span
              key={i}
              className="absolute bottom-10 h-1.5 w-1.5 rounded-full blur-[0.5px]"
              style={{
                left: `${leftPct}%`,
                backgroundColor: backdrop.moteColor,
                animation: `jrpg-ambient-mote ${3.6 + (i % 3) * 1.1}s ease-in-out ${i * 0.55}s infinite`,
              }}
            />
          ))}
        </div>

        {/* Stage Floor Lighting Plane */}
        <div
          className="pointer-events-none absolute inset-x-0 bottom-0 h-[42%] border-t border-white/10"
          style={{ background: backdrop.floorColor }}
        />

        {/* Center Clash Lane & Range Band Guide */}
        <div className="pointer-events-none absolute inset-y-12 left-1/2 w-px -translate-x-1/2 bg-gradient-to-b from-transparent via-white/20 to-transparent" />
        <div className="relative z-10 flex items-center justify-between text-[9px] font-bold uppercase tracking-widest text-white/40 px-1">
          <span>Far · Close · Melee</span>
          <span className="text-amber-300/60">VS</span>
          <span>Melee · Close · Far</span>
        </div>

        {/* Active JRPG Action Banner */}
        <div className="relative z-20 mx-auto mt-1 flex min-h-[28px] max-w-full items-center gap-2">
          {activeEvent && isPlayingAnim && !isVictory && !isDefeat ? (
            <div
              key={activeEvent.id}
              className="flex items-center gap-2 rounded-full border border-amber-400/50 bg-slate-950/90 px-3 py-1 text-[11px] font-semibold text-white shadow-lg backdrop-blur anim-banner-pop"
            >
              <span className="truncate max-w-[230px] sm:max-w-[360px]">{activeEvent.summary}</span>
              <button
                onClick={onSkipAnim}
                className="shrink-0 rounded-full bg-slate-800 px-2 py-0.5 text-[10px] text-amber-300 hover:bg-slate-700"
              >
                Skip ⏭
              </button>
            </div>
          ) : playerCanAct ? (
            <div className="rounded-full border border-amber-400/50 bg-amber-500/15 px-3 py-1 text-[11px] font-semibold text-amber-200">
              {player?.name}&apos;s Turn — choose an action or tap an enemy to target
            </div>
          ) : null}
        </div>

        {/* Projectile / Spell Beam Crossing Arena */}
        {showBeam && beamColors && (
          <div
            key={`beam-${activeEvent!.id}`}
            className={`pointer-events-none absolute left-16 right-16 top-1/2 z-20 h-2 -translate-y-1/2 rounded-full ${
              activeEvent!.actorTeam === 'party' ? 'anim-beam-right' : 'anim-beam-left'
            }`}
            style={{
              background: `linear-gradient(90deg, transparent 0%, ${beamColors.primary} 55%, #ffffff 100%)`,
              boxShadow: `0 0 18px ${beamColors.glow}, 0 0 8px #ffffff`,
            }}
          />
        )}

        {/* Parallel Party (Left) vs Monsters (Right) Grid */}
        <div className="relative z-10 flex flex-1 items-center justify-between gap-2 py-2">
          {/* LEFT: Party Column */}
          <div className="flex flex-1 flex-col items-start justify-center gap-3 pl-0.5">
            {state.partyIds.map((id) => {
              const ent = state.entities[id];
              if (!ent) return null;
              const hp = snap?.partyHp[id] ?? ent.pools.hp;
              const mp = snap?.partyMp[id] ?? ent.pools.mp;
              const downed = snap?.partyDowned[id] ?? ent.downed;
              const dead = snap?.partyDead[id] ?? ent.dead;
              const statuses = snap?.partyStatuses[id] ?? ent.statuses;
              const band = snap?.bands[id] ?? turnOrder.find((s) => s.entityId === id)?.band ?? ent.defaultBand;
              return (
                <BattlerCard
                  key={id}
                  entity={ent}
                  portraitOverrides={state.portraitOverrides ?? {}}
                  side="party"
                  hp={hp}
                  mp={mp}
                  downed={downed}
                  dead={dead}
                  statuses={statuses}
                  band={band}
                  isActing={isPlayingAnim && activeEvent?.actorId === id}
                  isTurnOwner={visualTurnOwnerId === id}
                  isTargetSelected={false}
                  isHitTarget={isPlayingAnim && Boolean(activeEvent?.targetIds.includes(id))}
                  event={activeEvent}
                />
              );
            })}
          </div>

          {/* RIGHT: Monsters Column */}
          <div className="flex flex-1 flex-col items-end justify-center gap-3 pr-0.5">
            {enemyList.map((enemy) => {
              const hp = snap?.enemyHp[enemy.id] ?? enemy.pools.hp;
              const dead = snap?.enemyDead[enemy.id] ?? enemy.dead;
              const statuses = snap?.enemyStatuses[enemy.id] ?? enemy.statuses;
              const band =
                snap?.bands[enemy.id] ?? turnOrder.find((s) => s.entityId === enemy.id)?.band ?? enemy.defaultBand;
              const threatRow = snap?.threat[enemy.id] ?? state.combat?.threat[enemy.id] ?? {};
              const topAggro = Object.entries(threatRow).sort((a, b) => b[1] - a[1])[0];
              const aggroName = topAggro ? state.entities[topAggro[0]]?.name : null;
              return (
                <BattlerCard
                  key={enemy.id}
                  entity={enemy}
                  portraitOverrides={state.portraitOverrides ?? {}}
                  side="enemy"
                  hp={hp}
                  downed={false}
                  dead={dead}
                  statuses={statuses}
                  band={band}
                  isActing={isPlayingAnim && activeEvent?.actorId === enemy.id}
                  isTurnOwner={visualTurnOwnerId === enemy.id}
                  isTargetSelected={activeTargetId === enemy.id}
                  isHitTarget={isPlayingAnim && Boolean(activeEvent?.targetIds.includes(enemy.id))}
                  event={activeEvent}
                  aggroName={aggroName}
                  onClick={() => onSelectTarget(enemy.id)}
                />
              );
            })}
          </div>
        </div>

        {/* Victory Overlay Banner */}
        {isVictory && (
          <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/55 p-4 backdrop-blur-[2px]">
            <div className="w-full max-w-sm rounded-3xl border border-amber-400/60 bg-slate-950/95 p-5 text-center shadow-2xl anim-stage-in">
              <div className="text-2xl font-black tracking-wide text-amber-300 drop-shadow">
                VICTORY!
              </div>
              <div className="mt-1 text-xs text-slate-300">All enemies defeated</div>
              {activeEvent?.lootPills && activeEvent.lootPills.length > 0 && (
                <div className="mt-3 flex flex-wrap justify-center gap-1.5">
                  {activeEvent.lootPills.map((pill, idx) => (
                    <span
                      key={idx}
                      className="rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-emerald-200"
                    >
                      {pill}
                    </span>
                  ))}
                </div>
              )}
              <button
                onClick={onDismissEndBanner}
                className="mt-4 w-full rounded-xl bg-amber-500 py-2.5 text-sm font-bold text-slate-950 hover:bg-amber-400"
              >
                Continue
              </button>
            </div>
          </div>
        )}

        {/* Defeat Overlay Banner */}
        {isDefeat && !isVictory && (
          <div className="absolute inset-0 z-30 flex items-center justify-center bg-rose-950/75 p-4 backdrop-blur-[2px]">
            <div className="w-full max-w-sm rounded-3xl border border-rose-400/60 bg-slate-950/95 p-5 text-center shadow-2xl anim-stage-in">
              <div className="text-2xl font-black tracking-wide text-rose-400">DEFEAT</div>
              <div className="mt-1 text-xs text-slate-300">
                Your party has fallen. Recover in Oakhaven or undo the last turn.
              </div>
              <div className="mt-4 flex gap-2">
                {state.previousState && (
                  <button
                    onClick={() => {
                      onDismissEndBanner();
                      dispatch({ type: 'UNDO_LAST' });
                    }}
                    className="flex-1 rounded-xl border border-slate-700 bg-slate-800 py-2.5 text-xs font-bold text-slate-100"
                  >
                    ↩ Undo Turn
                  </button>
                )}
                <button
                  onClick={() => {
                    onDismissEndBanner();
                    dispatch({ type: 'RESET_DEFEAT_TO_TOWN' });
                  }}
                  className="flex-1 rounded-xl bg-rose-500 py-2.5 text-xs font-bold text-slate-950"
                >
                  Town (-10g)
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Compact Mini-Log Strip (no spoiler peek while animations are playing!) */}
        {(isPlayingAnim && activeEvent ? activeEvent.summary : latestFeed?.text) && !isVictory && !isDefeat && (
          <div className="relative z-10 rounded-xl border border-white/10 bg-slate-950/75 px-2.5 py-1.5 text-[11px] text-slate-200 backdrop-blur">
            <span className={!isPlayingAnim && latestFeed?.kind === 'dice' ? 'font-mono text-amber-200' : ''}>
              {isPlayingAnim && activeEvent ? activeEvent.summary : latestFeed?.text}
            </span>
          </div>
        )}
      </main>

      {/* Bottom Dock: Tap-to-Roll Card OR Combat Actions */}
      <footer className="pb-safe border-t border-slate-800 bg-[#0d111a] px-3 pt-2">
        {state.pendingRoll ? (
          <div className="-mx-3">
            <RollCard
              request={state.pendingRoll}
              onRoll={(adv, ids) =>
                dispatch({ type: 'RESOLVE_PENDING_ROLL', advantageMode: adv, enabledModifierIds: ids })
              }
              onCancel={() => dispatch({ type: 'CANCEL_PENDING_ROLL' })}
            />
          </div>
        ) : playerCanAct && player && activeTargetId ? (
          <div className="flex flex-wrap gap-1.5 pb-1">
            <button
              onClick={() => dispatch({ type: 'COMBAT_ATTACK', targetId: activeTargetId })}
              className={`rounded-xl px-3 py-2 text-xs font-bold ${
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
                  disabled={cd > 0 || noMp}
                  onClick={() => dispatch({ type: 'COMBAT_SKILL', skillId: sid, targetId })}
                  className="rounded-xl border border-sky-500/40 bg-sky-500/15 px-3 py-2 text-xs font-medium text-sky-100 disabled:opacity-35"
                >
                  {skill.name}
                  {cd > 0 ? ` (${cd}t)` : ` ${skill.mpCost}MP`}
                </button>
              );
            })}
            {consumableInBag && (
              <button
                onClick={() => dispatch({ type: 'USE_ITEM', itemId: consumableInBag.itemId, targetId: player.id })}
                className="rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3 py-2 text-xs font-medium text-emerald-200"
              >
                🧪 Potion ({consumableInBag.qty})
              </button>
            )}
            <button
              onClick={() => dispatch({ type: 'COMBAT_GUARD' })}
              className="rounded-xl border border-blue-500/40 bg-blue-500/15 px-3 py-2 text-xs font-medium text-blue-200"
            >
              🛡 Guard
            </button>
            {playerBand !== 'Melee' && (
              <button
                onClick={() => dispatch({ type: 'COMBAT_MOVE', direction: 'advance' })}
                className="rounded-xl border border-slate-600 bg-slate-800 px-3 py-2 text-xs text-slate-100"
              >
                ↑ Advance
              </button>
            )}
            {playerBand !== 'Far' && (
              <button
                onClick={() => dispatch({ type: 'COMBAT_MOVE', direction: 'retreat' })}
                className="rounded-xl border border-slate-600 bg-slate-800 px-3 py-2 text-xs text-slate-100"
              >
                ↓ Retreat
              </button>
            )}
            <button
              onClick={() => dispatch({ type: 'COMBAT_FLEE' })}
              className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-300"
            >
              Flee
            </button>
          </div>
        ) : (
          <div className="flex items-center justify-center py-2.5 text-[11px] text-slate-400">
            {isVictory
              ? 'Victory!'
              : isDefeat
                ? 'Defeated'
                : isPlayingAnim
                  ? isFastForward
                    ? 'Fast-forwarding combat sequence...'
                    : 'Playing turn animation...'
                  : 'Waiting for next turn...'}
          </div>
        )}
      </footer>
    </div>
  );
}
