import {
  BookOpen,
  ChevronDown,
  Clock3,
  Coins,
  MapPin,
  Settings2,
  ShieldCheck,
  Undo2,
} from 'lucide-react';
import { formatClockShort } from '../../engine';
import { cn } from '../../lib/utils';
import { Entity, GameState, WorldNode } from '../../types/game';
import { IconButton, ResourceBar, SaveIndicator } from '../ui/AppUI';

interface GameHeaderProps {
  campaignName: string;
  node?: WorldNode;
  player?: Entity;
  clock: GameState['clock'];
  gold: number;
  currencyLabel?: string;
  hpLabel?: string;
  mpLabel?: string;
  contextPct: number;
  saveStatus: 'saving' | 'saved' | 'error';
  canUndo: boolean;
  onUndo: () => void;
  onOpenCampaign: () => void;
  onOpenSettings: () => void;
  onOpenUsage: () => void;
}

export function GameHeader({
  campaignName,
  node,
  player,
  clock,
  gold,
  currencyLabel = 'gold',
  hpLabel = 'Health',
  mpLabel = 'Focus',
  contextPct,
  saveStatus,
  canUndo,
  onUndo,
  onOpenCampaign,
  onOpenSettings,
  onOpenUsage,
}: GameHeaderProps) {
  const contextTone = contextPct >= 80 ? 'text-rose-300 border-rose-400/30 bg-rose-400/10' : contextPct >= 55 ? 'text-amber-200 border-amber-300/30 bg-amber-300/10' : 'text-emerald-300 border-emerald-400/20 bg-emerald-400/[0.07]';
  return (
    <header className="pt-safe relative z-20 shrink-0 border-b border-white/[0.08] bg-[#0d1118]/95 px-3.5 shadow-[0_8px_28px_rgba(0,0,0,0.2)] backdrop-blur-xl">
      <div className="flex h-7 items-center gap-1.5">
        <button type="button" onClick={onOpenCampaign} className="pressable flex min-w-0 flex-1 items-center gap-1.5 text-left">
          <BookOpen size={12} className="shrink-0 text-amber-200/75" />
          <span className="truncate text-[10px] font-extrabold uppercase tracking-[0.12em] text-slate-400">{campaignName}</span>
          <ChevronDown size={11} className="shrink-0 text-slate-600" />
        </button>
        <SaveIndicator status={saveStatus} />
        <IconButton label="Undo last turn" size="sm" onClick={onUndo} disabled={!canUndo} className="-mr-1 h-7 w-7 border-transparent bg-transparent">
          <Undo2 size={14} />
        </IconButton>
        <IconButton label="Open settings" size="sm" onClick={onOpenSettings} className="-mr-1.5 h-7 w-7 border-transparent bg-transparent">
          <Settings2 size={15} />
        </IconButton>
      </div>

      <div className="mt-0.5 flex items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-1.5" title={node?.region ? `${node.name} — ${node.region}` : node?.name}>
          <MapPin size={12} className="shrink-0 text-amber-200/70" />
          <h1 className="truncate font-serif text-[17px] font-semibold leading-5 tracking-[-0.015em] text-slate-50">{node?.name ?? 'Uncharted'}</h1>
        </div>
        <div className="flex shrink-0 items-center gap-2.5">
          <span
            className="inline-flex items-center gap-1 text-[11px] font-bold tabular-nums text-amber-200"
            title={`${gold} ${currencyLabel}`}
            aria-label={`${gold} ${currencyLabel}`}
          >
            <Coins size={12} className="shrink-0" />
            {gold}
          </span>
          <span className="inline-flex items-center gap-1 font-mono text-[10px] font-semibold tabular-nums text-slate-400">
            <Clock3 size={11} className="shrink-0" />
            {formatClockShort(clock)}
          </span>
        </div>
      </div>

      <div className="mt-1.5 flex items-center gap-2 pb-2">
        <div className="flex min-w-0 flex-1 gap-2.5">
          <ResourceBar compact label={hpLabel} value={player?.pools.hp ?? 0} max={player?.derived.max_hp ?? 1} tone="hp" />
          <ResourceBar compact label={mpLabel} value={player?.pools.mp ?? 0} max={player?.derived.max_mp ?? 1} tone="mp" />
        </div>
        <button
          type="button"
          onClick={onOpenUsage}
          className={cn('pressable flex h-7 shrink-0 items-center gap-1 rounded-lg border px-2', contextTone)}
          title={`Context and cache usage: ${contextPct}%`}
          aria-label={`Context usage ${contextPct}%`}
        >
          <ShieldCheck size={11} />
          <span className="font-mono text-[10px] font-bold tabular-nums">{contextPct}%</span>
        </button>
      </div>
    </header>
  );
}
