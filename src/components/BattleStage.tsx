import { CSSProperties, useMemo, useState } from 'react';
import {
  Dices,
  Flag,
  Info,
  List,
  MessageSquare,
  RotateCcw,
  Send,
  SkipForward,
  Sparkles,
  Swords,
  X,
} from 'lucide-react';
import { GameAction } from '../engine';
import { CombatActionBar } from './composer/CombatActionBar';
import {
  ActiveStatus,
  CombatAnimEvent,
  CombatVisualElement,
  EnemyTelegraph,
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
  selectedAllyId?: string | null;
  onSelectAlly?: (id: string) => void;
  llmReady?: boolean;
  onNarrateAftermath?: () => void;
  onSendParley?: (text: string) => void;
  onSkipAnim: () => void;
  onCloseToFeed: () => void;
  onDismissEndBanner: () => void;
  dispatch: (action: GameAction) => void;
  fallbackEnemies: Record<string, Entity>;
  fallbackTurnOrder: { entityId: string; band: 'Melee' | 'Close' | 'Far'; team: 'party' | 'enemy' }[];
}

function getElementColors(el: CombatVisualElement): { primary: string; glow: string } {
  switch (el) {
    case 'fire':
      return { primary: '#fb923c', glow: 'rgba(249,115,22,0.8)' };
    case 'ice':
      return { primary: '#67e8f9', glow: 'rgba(103,232,249,0.78)' };
    case 'lightning':
      return { primary: '#fde047', glow: 'rgba(250,204,21,0.85)' };
    case 'cyber':
      return { primary: '#22d3ee', glow: 'rgba(34,211,238,0.82)' };
    case 'void':
      return { primary: '#a855f7', glow: 'rgba(168,85,247,0.82)' };
    case 'bleed':
      return { primary: '#fb7185', glow: 'rgba(225,29,72,0.82)' };
    case 'radiant':
      return { primary: '#fde047', glow: 'rgba(253,224,71,0.78)' };
    case 'acid':
      return { primary: '#84cc16', glow: 'rgba(132,204,22,0.75)' };
    case 'heal':
      return { primary: '#34d399', glow: 'rgba(52,211,153,0.75)' };
    case 'shield':
      return { primary: '#60a5fa', glow: 'rgba(96,165,250,0.75)' };
    case 'buff':
      return { primary: '#fbbf24', glow: 'rgba(251,191,36,0.72)' };
    case 'debuff':
      return { primary: '#c084fc', glow: 'rgba(192,132,252,0.72)' };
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
    case 'burning':
      return 'Burn';
    case 'bleeding':
      return 'Bleed';
    case 'marked':
      return 'Mark';
    case 'shielded':
      return 'Shield';
    case 'empowered':
      return 'Emp.';
    case 'silenced':
      return 'Sil.';
    case 'charging':
      return 'Charge';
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
    case 'burning':
      return 'bg-orange-500/25 border-orange-400/60 text-orange-200';
    case 'bleeding':
      return 'bg-rose-500/25 border-rose-400/60 text-rose-200';
    case 'charging':
      return 'bg-rose-600/35 border-amber-300/80 text-amber-100 animate-pulse';
    case 'guarding':
    case 'shielded':
      return 'bg-blue-500/25 border-blue-400/60 text-blue-200';
    case 'poisoned':
      return 'bg-lime-500/25 border-lime-400/60 text-lime-200';
    case 'regen':
      return 'bg-emerald-500/25 border-emerald-400/60 text-emerald-200';
    case 'blessed':
    case 'empowered':
      return 'bg-amber-400/25 border-amber-300/60 text-amber-100';
    case 'silenced':
      return 'bg-indigo-500/25 border-indigo-400/60 text-indigo-200';
    case 'weakened':
    case 'marked':
      return 'bg-purple-500/25 border-purple-400/60 text-purple-200';
    case 'downed':
      return 'bg-rose-600/35 border-rose-400/70 text-rose-100';
    default:
      return 'bg-slate-700/60 border-slate-500/50 text-slate-200';
  }
}

function getThreatBadge(tier?: Entity['threatTier']): { label: string; className: string } | null {
  switch (tier) {
    case 'elite':
      return { label: 'ELITE', className: 'border-sky-300/60 bg-sky-500/30 text-sky-100' };
    case 'rare':
      return { label: 'RARE', className: 'border-cyan-300/70 bg-cyan-500/35 text-cyan-100' };
    case 'boss':
      return { label: 'BOSS', className: 'border-amber-300/80 bg-amber-500/35 text-amber-100' };
    case 'overwhelming':
      return { label: 'EXTREME', className: 'border-rose-300/90 bg-rose-600/45 text-rose-100' };
    default:
      return null;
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

function ElementalImpactOverlay({ element }: { element: CombatVisualElement }) {
  if (element === 'fire') {
    return (
      <div className="pointer-events-none absolute inset-0 overflow-hidden anim-vfx-pop" style={{ background: 'radial-gradient(circle, rgba(251,146,60,0.75) 0%, rgba(220,38,38,0.45) 55%, transparent 80%)' }}>
        <svg viewBox="0 0 100 100" className="h-full w-full">
          <path d="M50 12 C62 32 76 44 68 68 C62 84 38 84 32 68 C24 46 38 30 50 12 Z" fill="rgba(254,215,170,0.75)" />
          <circle cx="30" cy="30" r="3" fill="#fef08a" />
          <circle cx="72" cy="24" r="2.5" fill="#fdba74" />
          <circle cx="64" cy="76" r="2.5" fill="#fef08a" />
        </svg>
      </div>
    );
  }
  if (element === 'ice') {
    return (
      <div className="pointer-events-none absolute inset-0 overflow-hidden anim-vfx-pop" style={{ background: 'radial-gradient(circle, rgba(165,243,252,0.68) 0%, rgba(6,182,212,0.3) 65%, transparent 85%)' }}>
        <svg viewBox="0 0 100 100" className="h-full w-full">
          <polygon points="50,10 62,48 50,88 38,48" fill="rgba(236,254,255,0.85)" />
          <polygon points="16,42 48,46 84,42 48,54" fill="rgba(103,232,249,0.7)" />
          <polygon points="24,22 50,50 76,78 46,52" fill="rgba(255,255,255,0.65)" />
        </svg>
      </div>
    );
  }
  if (element === 'lightning' || element === 'cyber') {
    const stroke = element === 'cyber' ? '#22d3ee' : '#fde047';
    return (
      <div className="pointer-events-none absolute inset-0 anim-vfx-pop" style={{ background: `radial-gradient(circle, ${element === 'cyber' ? 'rgba(34,211,238,0.45)' : 'rgba(254,240,138,0.5)'} 0%, transparent 72%)` }}>
        <svg viewBox="0 0 100 100" className="h-full w-full">
          <polyline points="58,6 38,42 54,46 32,94 64,46 48,42 70,8" fill="none" stroke={stroke} strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
          <polyline points="58,6 38,42 54,46 32,94" fill="none" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" />
        </svg>
      </div>
    );
  }
  if (element === 'bleed') {
    return (
      <div className="pointer-events-none absolute inset-0 anim-vfx-pop">
        <svg viewBox="0 0 100 100" className="h-full w-full">
          <line x1="14" y1="84" x2="86" y2="16" stroke="#e11d48" strokeWidth="7" strokeLinecap="round" />
          <line x1="20" y1="80" x2="82" y2="20" stroke="#ffe4e6" strokeWidth="2.5" strokeLinecap="round" />
          <circle cx="72" cy="70" r="4" fill="#fb7185" />
          <circle cx="28" cy="30" r="3" fill="#e11d48" />
        </svg>
      </div>
    );
  }
  if (element === 'void' || element === 'debuff') {
    return (
      <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
        <svg viewBox="0 0 100 100" className="h-[88%] w-[88%] anim-void-lock">
          <circle cx="50" cy="50" r="36" fill="none" stroke="#c084fc" strokeWidth="4" strokeDasharray="16 8" />
          <circle cx="50" cy="50" r="20" fill="rgba(88,28,135,0.45)" stroke="#f5d0fe" strokeWidth="2" />
        </svg>
      </div>
    );
  }
  if (element === 'acid') {
    return (
      <div className="pointer-events-none absolute inset-0 anim-vfx-pop" style={{ background: 'radial-gradient(circle, rgba(132,204,22,0.58) 0%, transparent 72%)' }}>
        <svg viewBox="0 0 100 100" className="h-full w-full">
          <circle cx="30" cy="60" r="6" fill="#bef264" opacity="0.8" />
          <circle cx="62" cy="40" r="8" fill="#84cc16" opacity="0.7" />
          <circle cx="50" cy="72" r="5" fill="#ecfccb" opacity="0.85" />
        </svg>
      </div>
    );
  }
  // physical cross-slash
  return (
    <div className="pointer-events-none absolute inset-0 anim-vfx-pop">
      <svg viewBox="0 0 100 100" className="h-full w-full">
        <line x1="12" y1="84" x2="88" y2="16" stroke="#ffffff" strokeWidth="5.5" strokeLinecap="round" />
        <line x1="18" y1="22" x2="82" y2="80" stroke="#fde68a" strokeWidth="3.5" strokeLinecap="round" />
        <circle cx="50" cy="50" r="10" fill="rgba(255,255,255,0.65)" />
      </svg>
    </div>
  );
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
  isAllySelected,
  isHitTarget,
  event,
  aggroName,
  telegraph,
  onClick,
  onInspect,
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
  isAllySelected: boolean;
  isHitTarget: boolean;
  event: CombatAnimEvent | null;
  aggroName?: string | null;
  telegraph?: EnemyTelegraph;
  onClick?: () => void;
  onInspect?: () => void;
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
      event.type === 'guard' ||
      event.type === 'telegraph' ||
      event.type === 'phase_shift');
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
    (event.type === 'guard' || event.type === 'buff' || event.statusKey === 'taunted' || event.statusKey === 'guarding' || event.statusKey === 'shielded');
  const showElementOverlay = shouldShake && event;

  const colors = event ? getElementColors(event.element) : { primary: '#fbbf24', glow: 'rgba(251,191,36,0.6)' };
  const threatBadge = side === 'enemy' ? getThreatBadge(entity.threatTier) : null;

  const statusAura = statuses.some((s) => s.key === 'charging')
    ? 'shadow-[0_0_20px_rgba(244,63,94,0.65)]'
    : statuses.some((s) => s.key === 'guarding' || s.key === 'shielded')
      ? 'shadow-[0_0_16px_rgba(96,165,250,0.45)]'
      : statuses.some((s) => s.key === 'blessed' || s.key === 'empowered')
        ? 'shadow-[0_0_16px_rgba(253,224,71,0.45)]'
        : statuses.some((s) => s.key === 'taunted')
          ? 'shadow-[0_0_16px_rgba(249,115,22,0.5)]'
          : statuses.some((s) => s.key === 'burning')
            ? 'shadow-[0_0_16px_rgba(251,146,60,0.5)]'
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
    if (event.type === 'interrupt') return { text: 'INTERRUPTED!', color: 'text-amber-300' };
    if (event.type === 'phase_shift') return { text: 'PHASE 2!', color: 'text-rose-300' };
    if (event.type === 'telegraph') return { text: 'CHARGING!', color: 'text-amber-300' };
    if (event.type === 'dot') return { text: `-${event.value ?? 0}`, color: event.element === 'fire' ? 'text-orange-300' : event.element === 'bleed' ? 'text-rose-300' : 'text-lime-300' };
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
          text: `${event.crit ? 'CRIT ' : ''}-${event.value}${event.crit ? '!' : ''}`,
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
              : isAllySelected && !dead
                ? 'bg-emerald-400/45'
                : 'bg-black/60'
        }`}
      />

      <div className="relative">
        <button
          type="button"
          disabled={dead}
          onClick={onClick}
          key={`${entity.id}-${isActing || isHitTarget ? event?.id ?? 'idle' : 'idle'}`}
          className={`relative w-[88px] sm:w-[108px] rounded-2xl border p-1 text-left transition ${motionClass} ${statusAura} ${
            isTurnOwner && !dead
              ? 'border-amber-300/90 bg-slate-900/95 ring-2 ring-amber-400/45'
              : isTargetSelected && !dead
                ? 'border-rose-400/90 bg-slate-900/95 ring-2 ring-rose-500/45'
                : isAllySelected && !dead
                  ? 'border-emerald-300/90 bg-slate-900/95 ring-2 ring-emerald-400/45'
                  : downed
                    ? 'border-rose-600/70 bg-rose-950/75'
                    : 'border-slate-700/80 bg-slate-950/80'
          } ${!dead ? 'cursor-pointer active:scale-[0.97]' : 'cursor-default'}`}
        >
          {/* Active Turn Indicator Pill */}
          {isTurnOwner && !dead && (
            <div className="pointer-events-none absolute -top-2.5 left-1/2 z-20 -translate-x-1/2 whitespace-nowrap rounded-full border border-amber-300/80 bg-amber-500 px-1.5 py-px text-[8px] font-black uppercase tracking-wider text-slate-950 shadow">
              {entity.isPlayer ? 'YOUR TURN' : 'ACTING'}
            </div>
          )}

          {/* Telegraph Warning Badge */}
          {telegraph && !dead && !isTurnOwner && (
            <div className="pointer-events-none absolute -top-2.5 left-1/2 z-20 -translate-x-1/2 whitespace-nowrap rounded-full border border-amber-300 bg-rose-600 px-1.5 py-px text-[7px] font-black uppercase tracking-wider text-white shadow animate-pulse">
              ⚠ {telegraph.skillName.slice(0, 11)}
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

          {/* Portrait Frame */}
          <div className="relative overflow-hidden rounded-xl">
            <PortraitFrame entity={entity} overrides={portraitOverrides} variant="stage" flipX={false} />

            {/* Range Band Corner Tag */}
            <span className="pointer-events-none absolute left-1 top-1 rounded bg-black/65 px-1 py-px text-[8px] font-bold uppercase text-slate-200 backdrop-blur-[1px]">
              {band[0]}
            </span>

            {/* Threat Tier Badge */}
            {threatBadge && !dead && (
              <span className={`pointer-events-none absolute bottom-5 left-1 rounded border px-1 py-px text-[7px] font-black tracking-wider ${threatBadge.className}`}>
                {threatBadge.label}
              </span>
            )}

            {/* Impact VFX overlays */}
            {showHealPillar && (
              <div
                className="pointer-events-none absolute inset-0 anim-heal-pillar"
                style={{
                  background:
                    'linear-gradient(180deg, rgba(52,211,153,0.12) 0%, rgba(52,211,153,0.78) 55%, rgba(253,224,71,0.5) 100%)',
                }}
              />
            )}
            {showShieldRing && (
              <div
                className="pointer-events-none absolute inset-2 rounded-full border-2 anim-shield-ring"
                style={{ borderColor: colors.primary, boxShadow: `0 0 12px ${colors.glow}` }}
              />
            )}
            {showElementOverlay && event && <ElementalImpactOverlay element={event.element} />}

            {/* Name Overlay */}
            <div className="pointer-events-none absolute inset-x-1 bottom-0.5 flex items-end justify-between gap-1">
              <span className="truncate text-[10px] font-bold text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]">
                {entity.name}
              </span>
              {dead && <span className="rounded bg-black/80 px-1 text-[8px] font-bold text-rose-400">KO</span>}
              {downed && !dead && <span className="rounded bg-rose-600/90 px-1 text-[8px] font-bold text-white">DOWN</span>}
            </div>
          </div>

          {/* Bars with Delayed HP Drain Ghost Trail */}
          <div className="mt-1 space-y-0.5 px-0.5">
            <div className="flex items-center justify-between text-[9px] font-mono leading-none text-slate-300">
              <span>{dead ? '0' : hp}/{maxHp}</span>
              {side === 'enemy' && aggroName && !dead && (
                <span className="max-w-[44px] truncate font-sans font-semibold text-amber-300">
                  {aggroName}
                </span>
              )}
            </div>
            <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
              {/* Ghost trail (slowly eases down behind instant HP bar) */}
              <div
                className="absolute inset-y-0 left-0 bg-amber-200/75 transition-all duration-700 ease-out"
                style={{ width: `${hpPct}%` }}
              />
              <div
                className={`relative h-full transition-all duration-150 ${side === 'party' ? (hpPct < 35 ? 'bg-rose-500' : 'bg-emerald-400') : 'bg-rose-500'}`}
                style={{ width: `${hpPct}%` }}
              />
            </div>
            {side === 'party' && mp !== undefined && (
              <div className="h-1 w-full overflow-hidden rounded-full bg-slate-800/90">
                <div className="h-full bg-sky-400 transition-all duration-300" style={{ width: `${mpPct}%` }} />
              </div>
            )}
          </div>

          {/* Active Status Pills */}
          {statuses.length > 0 && (
            <div className="mt-1 flex flex-wrap gap-0.5 px-0.5">
              {statuses.slice(0, 3).map((st) => (
                <span
                  key={st.key}
                  className={`rounded border px-1 py-px text-[7px] font-semibold leading-none ${getStatusPillStyle(st.key)}`}
                >
                  {getStatusShortLabel(st)} {st.key === 'downed' ? '' : st.remaining}
                </span>
              ))}
            </div>
          )}
        </button>

        {/* Combatant Inspector Button */}
        {onInspect && !dead && (
          <button
            type="button"
            aria-label={`Inspect ${entity.name}`}
            onClick={(e) => {
              e.stopPropagation();
              onInspect();
            }}
            className="absolute -right-1 top-1 z-20 flex h-4 w-4 items-center justify-center rounded-full border border-white/20 bg-slate-900/90 text-slate-300 hover:border-amber-300 hover:text-amber-200"
          >
            <Info size={9} />
          </button>
        )}
      </div>

      {/* Floating Damage / Heal / Status Pop */}
      {floatText && (
        <div
          key={`pop-${event?.id}`}
          className={`pointer-events-none absolute left-1/2 top-2 z-30 whitespace-nowrap font-black tracking-tight drop-shadow-[0_2px_6px_rgba(0,0,0,0.95)] anim-float-pop ${
            event?.crit ? 'text-xl scale-110' : 'text-sm'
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
  selectedAllyId,
  onSelectAlly,
  llmReady,
  onNarrateAftermath,
  onSendParley,
  onSkipAnim,
  onCloseToFeed,
  onDismissEndBanner,
  dispatch,
  fallbackEnemies,
  fallbackTurnOrder,
}: BattleStageProps) {
  const [inspectedId, setInspectedId] = useState<string | null>(null);
  const [parleyOpen, setParleyOpen] = useState(false);
  const [parleyText, setParleyText] = useState('');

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
  const isYield = activeEvent?.type === 'yield';
  const isDefeat =
    activeEvent?.type === 'defeat' ||
    Boolean(state.combat && !state.combat.active && state.combat.lastOutcome === 'defeat');

  const trueTurnOwnerId = state.combat?.active
    ? state.combat.turnOrder[state.combat.activeIndex]?.entityId ?? null
    : null;
  const visualTurnOwnerId = isPlayingAnim && activeEvent?.actorId ? activeEvent.actorId : trueTurnOwnerId;

  const playerCanAct = Boolean(
    state.combat?.active &&
      !isPlayingAnim &&
      !state.pendingRoll &&
      player &&
      trueTurnOwnerId === player.id,
  );

  const playerSlot = state.combat?.turnOrder.find((s) => s.entityId === player?.id);
  const playerBand = snap?.bands[player?.id ?? ''] ?? playerSlot?.band ?? player?.defaultBand ?? 'Melee';
  const targetBand = activeTargetId
    ? snap?.bands[activeTargetId] ?? turnOrder.find((s) => s.entityId === activeTargetId)?.band ?? 'Melee'
    : 'Melee';
  const backdrop = getZoneBackdrop(node?.nodeType);
  const beamColors = activeEvent ? getElementColors(activeEvent.element) : null;
  const showBeam =
    Boolean(activeEvent?.isRanged) &&
    !activeEvent?.isAoe &&
    activeEvent &&
    (activeEvent.type === 'attack' || activeEvent.type === 'skill') &&
    activeEvent.targetIds.length > 0;
  const showAoeSweep =
    Boolean(activeEvent?.isAoe) &&
    activeEvent &&
    isPlayingAnim &&
    (activeEvent.type === 'skill' || activeEvent.type === 'heal' || activeEvent.type === 'buff');
  const isCritEvent =
    Boolean(activeEvent?.crit && (activeEvent.type === 'attack' || activeEvent.type === 'skill')) &&
    isPlayingAnim;
  const isKineticBanner =
    isPlayingAnim &&
    activeEvent &&
    (activeEvent.type === 'telegraph' || activeEvent.type === 'phase_shift' || activeEvent.type === 'interrupt');

  const inspectedEntity = inspectedId ? state.entities[inspectedId] ?? enemiesRecord[inspectedId] : undefined;
  const inspectedTelegraph = inspectedId ? state.combat?.enemyTelegraphs?.[inspectedId] : undefined;

  const animVars: CSSProperties = isFastForward
    ? ({ '--jrpg-dur': '230ms', '--jrpg-pop-dur': '420ms' } as CSSProperties)
    : ({ '--jrpg-dur': '520ms', '--jrpg-pop-dur': '900ms' } as CSSProperties);

  const latestFeed = getRecentDiceOrCombatFeed(state.feed);
  const report = state.lastBattleReport;

  const handleYield = () => {
    dispatch({
      type: 'END_COMBAT',
      outcome: 'yielded',
      summary: `${player?.name ?? 'The party'} yields from ${encounterLabel}.`,
    });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Combat stage"
      className="fixed inset-0 z-30 mx-auto flex h-dvh w-full max-w-[480px] flex-col overflow-hidden border-x border-white/[0.06] bg-[#080b12] text-slate-100 anim-stage-in"
      style={animVars}
    >
      {/* Top JRPG Header + Initiative Ribbon */}
      <header className="pt-safe shrink-0 border-b border-slate-800/90 bg-slate-950/95 px-3 pb-2 backdrop-blur">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-black uppercase tracking-wider text-rose-300">
                <Swords size={13} /> Round {currentRound}
              </span>
              <span className="truncate text-xs font-semibold text-white">{encounterLabel}</span>
              {state.combat?.stakes === 'non_lethal' && (
                <span className="rounded border border-emerald-400/40 bg-emerald-500/15 px-1.5 py-px text-[8px] font-bold uppercase text-emerald-200">
                  Duel
                </span>
              )}
              {isFastForward && isPlayingAnim && (
                <span className="rounded-full border border-emerald-400/50 bg-emerald-500/20 px-1.5 py-px text-[9px] font-bold text-emerald-200">
                  » 3×
                </span>
              )}
            </div>
            <div className="text-[10px] text-slate-400">{node?.name}</div>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {onSendParley && state.combat?.active && (
              <button
                type="button"
                onClick={() => setParleyOpen((o) => !o)}
                className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold transition ${
                  parleyOpen ? 'border-amber-300/60 bg-amber-500/20 text-amber-200' : 'border-slate-700 bg-slate-900 text-slate-300'
                }`}
                title="Improvise or Parley"
              >
                <span className="inline-flex items-center gap-1"><MessageSquare size={11} />RP</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => dispatch({ type: 'SET_AUTO_ROLL', enabled: !state.autoRoll })}
              className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold transition ${
                state.autoRoll
                  ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-200'
                  : 'border-slate-700 bg-slate-900 text-slate-300'
              }`}
              title="Toggle Auto-Roll (Fast-Forward Battle)"
            >
              <span className="inline-flex items-center gap-1">
                {state.autoRoll ? <Sparkles size={11} /> : <Dices size={11} />}
                {state.autoRoll ? 'Auto' : 'Roll'}
              </span>
            </button>
            <button
              type="button"
              onClick={onCloseToFeed}
              className="rounded-full border border-slate-700 bg-slate-900 px-2 py-0.5 text-[10px] text-slate-300 hover:bg-slate-800"
              title="Switch to Classic Feed View"
            >
              <span className="inline-flex items-center gap-1"><List size={11} />Feed</span>
            </button>
            <button
              type="button"
              aria-label="Undo last turn"
              title="Undo last turn"
              disabled={!state.previousState}
              onClick={() => {
                onSkipAnim();
                dispatch({ type: 'UNDO_LAST' });
              }}
              className="rounded-full border border-slate-700 bg-slate-900 px-2 py-0.5 text-[10px] text-slate-300 disabled:opacity-30"
            >
              <RotateCcw size={12} />
            </button>
          </div>
        </div>

        {/* Turn Order Mini-Portrait Queue */}
        <div className="mt-1.5 flex items-center gap-1.5 overflow-x-auto pb-0.5">
          <span className="shrink-0 text-[9px] font-bold uppercase tracking-wider text-slate-500">Turn</span>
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
                className={`flex shrink-0 items-center gap-1 rounded-full border p-0.5 pr-1.5 text-[9px] transition ${
                  isCurrent
                    ? 'scale-105 border-amber-300 bg-amber-500/20 text-amber-100'
                    : dead
                      ? 'border-slate-800 bg-slate-950/60 opacity-35'
                      : slot.team === 'enemy'
                        ? 'border-rose-500/35 bg-rose-950/35 text-rose-200'
                        : 'border-slate-700 bg-slate-900 text-slate-200'
                }`}
              >
                <PortraitFrame entity={ent} overrides={state.portraitOverrides} variant="mini" className="h-5 w-5 text-[9px]" />
                <span className="max-w-[54px] truncate font-semibold">{ent.name.split(' ')[0]}</span>
              </div>
            );
          })}
        </div>

        {/* Optional Improvise / Parley Bar */}
        {parleyOpen && onSendParley && state.combat?.active && (
          <form
            className="mt-1.5 flex gap-1.5"
            onSubmit={(e) => {
              e.preventDefault();
              const clean = parleyText.trim();
              if (!clean) return;
              onSendParley(clean);
              setParleyText('');
              setParleyOpen(false);
            }}
          >
            <input
              value={parleyText}
              onChange={(e) => setParleyText(e.target.value)}
              placeholder="Improvise a move, drop a chandelier, or offer truce..."
              className="flex-1 rounded-lg border border-amber-300/30 bg-slate-900 px-2.5 py-1.5 text-[11px] text-slate-100 placeholder:text-slate-500"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1 rounded-lg bg-amber-400 px-2.5 py-1.5 text-[10px] font-bold text-slate-950"
            >
              <Send size={11} />Send
            </button>
          </form>
        )}
      </header>

      {/* Main Parallel JRPG Arena */}
      <main
        key={isCritEvent ? `crit-${activeEvent?.id}` : 'arena'}
        className={`relative flex min-h-0 flex-1 flex-col justify-between overflow-hidden px-3 py-3 ${isCritEvent ? 'anim-arena-shake-heavy' : ''}`}
        style={{ background: backdrop.bg }}
      >
        {/* Crit Screen Radial Flash */}
        {isCritEvent && (
          <div
            key={`flash-${activeEvent?.id}`}
            className="pointer-events-none absolute inset-0 z-20 anim-crit-flash"
            style={{ background: 'radial-gradient(circle, rgba(254,240,138,0.65) 0%, rgba(251,146,60,0.22) 55%, transparent 80%)' }}
          />
        )}

        {/* Boss Kinetic Full-Width Banner */}
        {isKineticBanner && activeEvent && (
          <div
            key={`kban-${activeEvent.id}`}
            className={`pointer-events-none absolute inset-x-0 top-1/3 z-30 flex items-center justify-center border-y py-2.5 text-center text-sm font-black uppercase shadow-2xl anim-kinetic-banner ${
              activeEvent.type === 'interrupt'
                ? 'border-emerald-300/70 bg-emerald-950/90 text-emerald-200'
                : activeEvent.type === 'phase_shift'
                  ? 'border-rose-300/80 bg-rose-950/92 text-amber-200'
                  : 'border-amber-300/80 bg-rose-950/90 text-amber-200'
            }`}
          >
            {activeEvent.label}
          </div>
        )}

        {/* Ambient floating dust motes */}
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
        <div className="relative z-10 flex items-center justify-between px-1 text-[9px] font-bold uppercase tracking-widest text-white/40">
          <span>Far · Close · Melee</span>
          <span className="text-amber-300/60">VS</span>
          <span>Melee · Close · Far</span>
        </div>

        {/* Active JRPG Action Banner */}
        <div className="relative z-20 mx-auto mt-1 flex min-h-[28px] max-w-full items-center gap-2">
          {activeEvent && isPlayingAnim && !isVictory && !isDefeat && !isYield ? (
            <div
              key={activeEvent.id}
              className="flex items-center gap-2 rounded-full border border-amber-400/50 bg-slate-950/90 px-3 py-1 text-[11px] font-semibold text-white shadow-lg backdrop-blur anim-banner-pop"
            >
              <span className="max-w-[230px] truncate sm:max-w-[360px]">{activeEvent.summary}</span>
              <button
                type="button"
                onClick={onSkipAnim}
                className="shrink-0 rounded-full bg-slate-800 px-2 py-0.5 text-[10px] text-amber-300 hover:bg-slate-700"
              >
                <span className="inline-flex items-center gap-1"><SkipForward size={11} />Skip</span>
              </button>
            </div>
          ) : playerCanAct ? (
            <div className="rounded-full border border-amber-400/50 bg-amber-500/15 px-3 py-1 text-[11px] font-semibold text-amber-200">
              {player?.name}&apos;s Turn — tap an enemy or ally to target
            </div>
          ) : null}
        </div>

        {/* AoE Sweeping Wave */}
        {showAoeSweep && beamColors && (
          <div
            key={`aoe-${activeEvent!.id}`}
            className={`pointer-events-none absolute inset-y-12 left-0 right-0 z-20 ${
              activeEvent!.actorTeam === 'party' ? 'anim-aoe-sweep-right' : 'anim-aoe-sweep-left'
            }`}
            style={{
              background: `linear-gradient(90deg, transparent 0%, ${beamColors.glow} 50%, transparent 100%)`,
            }}
          />
        )}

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

        {/* Parallel Party (Left) vs Enemies (Right) Grid */}
        <div className="relative z-10 flex flex-1 items-center justify-between gap-2 py-2">
          {/* LEFT: Party Column (tappable for ally targeting!) */}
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
                  isAllySelected={selectedAllyId === id}
                  isHitTarget={isPlayingAnim && Boolean(activeEvent?.targetIds.includes(id))}
                  event={activeEvent}
                  onClick={() => onSelectAlly?.(id)}
                  onInspect={() => setInspectedId(id)}
                />
              );
            })}
          </div>

          {/* RIGHT: Enemies Column */}
          <div className="flex flex-1 flex-col items-end justify-center gap-3 pr-0.5">
            {enemyList.map((enemy) => {
              const hp = snap?.enemyHp[enemy.id] ?? enemy.pools.hp;
              const dead = snap?.enemyDead[enemy.id] ?? enemy.dead;
              const statuses = snap?.enemyStatuses[enemy.id] ?? enemy.statuses;
              const band = snap?.bands[enemy.id] ?? turnOrder.find((s) => s.entityId === enemy.id)?.band ?? enemy.defaultBand;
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
                  isAllySelected={false}
                  isHitTarget={isPlayingAnim && Boolean(activeEvent?.targetIds.includes(enemy.id))}
                  event={activeEvent}
                  aggroName={aggroName}
                  telegraph={state.combat?.enemyTelegraphs?.[enemy.id]}
                  onClick={() => onSelectTarget(enemy.id)}
                  onInspect={() => setInspectedId(enemy.id)}
                />
              );
            })}
          </div>
        </div>

        {/* Combatant Inspector Popover */}
        {inspectedEntity && (
          <div className="absolute inset-x-3 bottom-12 z-30 rounded-2xl border border-white/15 bg-slate-950/95 p-3 text-xs shadow-2xl backdrop-blur">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="flex items-center gap-1.5 font-bold text-white">
                  {inspectedEntity.name}
                  <span className="font-mono text-[10px] text-amber-300">Lv {inspectedEntity.level}</span>
                  {inspectedEntity.archetype && (
                    <span className="rounded bg-white/10 px-1.5 py-px text-[9px] uppercase text-slate-300">
                      {inspectedEntity.archetype}
                    </span>
                  )}
                  {inspectedEntity.threatTier && inspectedEntity.threatTier !== 'standard' && (
                    <span className="rounded bg-amber-500/20 px-1.5 py-px text-[9px] uppercase text-amber-200">
                      {inspectedEntity.threatTier}
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-[10px] text-slate-400">{inspectedEntity.blurb}</p>
              </div>
              <button type="button" onClick={() => setInspectedId(null)} className="text-slate-400 hover:text-white">
                <X size={14} />
              </button>
            </div>
            <div className="mt-2 flex flex-wrap gap-2 font-mono text-[10px] text-slate-200">
              <span>HP {inspectedEntity.pools.hp}/{inspectedEntity.derived.max_hp}</span>
              <span>MP {inspectedEntity.pools.mp}/{inspectedEntity.derived.max_mp}</span>
              <span>ATK {inspectedEntity.derived.atk}</span>
              <span>MAG {inspectedEntity.derived.mag}</span>
              <span>DEF {inspectedEntity.derived.def}</span>
              <span>MDEF {inspectedEntity.derived.mdef}</span>
              <span>DC {inspectedEntity.derived.evasion}</span>
            </div>
            {inspectedTelegraph && (
              <div className="mt-1.5 rounded-lg border border-rose-400/50 bg-rose-950/60 px-2 py-1 text-[10px] font-semibold text-amber-200">
                ⚠ Charging: {inspectedTelegraph.skillName} (stun to interrupt!)
              </div>
            )}
            {inspectedEntity.statuses.length > 0 && (
              <div className="mt-1.5 flex flex-wrap gap-1">
                {inspectedEntity.statuses.map((s) => (
                  <span key={s.key} className={`rounded border px-1.5 py-0.5 text-[9px] font-semibold ${getStatusPillStyle(s.key)}`}>
                    {s.label} ({s.remaining}t)
                  </span>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Victory / Yield Overlay Banner */}
        {(isVictory || isYield) && (
          <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/55 p-4 backdrop-blur-[2px]">
            <div className="w-full max-w-sm rounded-3xl border border-amber-400/60 bg-slate-950/95 p-5 text-center shadow-2xl anim-stage-in">
              <div className="text-2xl font-black tracking-wide text-amber-300 drop-shadow">
                {isYield ? 'COMBAT ENDED' : 'VICTORY!'}
              </div>
              <div className="mt-1 text-xs text-slate-300">
                {isYield ? report?.summary || activeEvent?.summary : 'All enemies defeated'}
              </div>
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
              <div className="mt-4 flex gap-2">
                {llmReady && onNarrateAftermath && report && (
                  <button
                    type="button"
                    onClick={() => {
                      onDismissEndBanner();
                      onNarrateAftermath();
                    }}
                    className="flex-1 rounded-xl border border-amber-300/40 bg-amber-500/15 py-2.5 text-xs font-bold text-amber-200 hover:bg-amber-500/25"
                  >
                    Narrate Aftermath
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    onDismissEndBanner();
                    dispatch({ type: 'CLEAR_BATTLE_REPORT' });
                  }}
                  className="flex-1 rounded-xl bg-amber-500 py-2.5 text-sm font-bold text-slate-950 hover:bg-amber-400"
                >
                  Continue
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Defeat Overlay Banner */}
        {isDefeat && !isVictory && !isYield && (
          <div className="absolute inset-0 z-30 flex items-center justify-center bg-rose-950/75 p-4 backdrop-blur-[2px]">
            <div className="w-full max-w-sm rounded-3xl border border-rose-400/60 bg-slate-950/95 p-5 text-center shadow-2xl anim-stage-in">
              <div className="text-2xl font-black tracking-wide text-rose-400">DEFEAT</div>
              <div className="mt-1 text-xs text-slate-300">
                Your party has fallen. Recover at your starting haven or undo the last turn.
              </div>
              <div className="mt-4 flex gap-2">
                {state.previousState && (
                  <button
                    type="button"
                    onClick={() => {
                      onDismissEndBanner();
                      dispatch({ type: 'UNDO_LAST' });
                    }}
                    className="flex-1 rounded-xl border border-slate-700 bg-slate-800 py-2.5 text-xs font-bold text-slate-100"
                  >
                    Undo Turn
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    onDismissEndBanner();
                    dispatch({ type: 'RESET_DEFEAT_TO_TOWN' });
                  }}
                  className="flex-1 rounded-xl bg-rose-500 py-2.5 text-xs font-bold text-slate-950"
                >
                  <span className="inline-flex items-center gap-1"><Flag size={12} />Recover</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Compact Mini-Log Strip */}
        {(isPlayingAnim && activeEvent ? activeEvent.summary : latestFeed?.text) && !isVictory && !isDefeat && !isYield && (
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
              key={state.pendingRoll.id}
              request={state.pendingRoll}
              onRoll={(adv, ids) =>
                dispatch({ type: 'RESOLVE_PENDING_ROLL', advantageMode: adv, enabledModifierIds: ids })
              }
              onCancel={() => dispatch({ type: 'CANCEL_PENDING_ROLL' })}
            />
          </div>
        ) : playerCanAct && player && activeTargetId ? (
          <CombatActionBar
            state={state}
            pack={pack}
            player={player}
            targetId={activeTargetId}
            targetName={enemiesRecord[activeTargetId]?.name}
            selectedAllyId={selectedAllyId}
            onSelectAlly={onSelectAlly}
            playerBand={playerBand}
            targetBand={targetBand}
            movedThisTurn={Boolean(playerSlot?.movedThisTurn)}
            onYield={handleYield}
            dispatch={dispatch}
          />
        ) : (
          <div className="flex items-center justify-center py-2.5 text-[11px] text-slate-400">
            {isVictory
              ? 'Victory!'
              : isYield
                ? 'Combat ended'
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
