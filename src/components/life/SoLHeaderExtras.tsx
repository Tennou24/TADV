import {
  Cloud,
  CloudRain,
  Coins,
  Lamp,
  Moon,
  Settings2,
  Smartphone,
  Snowflake,
  Sparkles,
  Sun,
  Undo2,
  Wind,
} from 'lucide-react';
import {
  CONDITION_META,
  SEASON_LABELS,
  SLOT_META,
  TIME_SLOTS,
  WEATHER_LABELS,
} from '../../engine/lifeClock';
import { hasSynergy } from '../../engine/lifeSchedules';
import { cn, percent } from '../../lib/utils';
import { Entity, WorldNode } from '../../types/game';
import { LifeSimState, SolThemePref, Weather } from '../../types/lifeSim';

function WeatherIcon({ weather }: { weather: Weather }) {
  switch (weather) {
    case 'sunny':
      return <Sun size={11} className="shrink-0 text-amber-500" />;
    case 'cloudy':
      return <Cloud size={11} className="shrink-0" style={{ color: 'var(--p-sub)' }} />;
    case 'rainy':
      return <CloudRain size={11} className="shrink-0 text-sky-500" />;
    case 'windy':
      return <Wind size={11} className="shrink-0 text-teal-600" />;
    case 'snow':
      return <Snowflake size={11} className="shrink-0 text-sky-400" />;
  }
}

interface SoLHeaderProps {
  campaignName: string;
  lifeSim: LifeSimState;
  funds: number;
  effectiveTheme: 'cream' | 'lamp';
  canUndo: boolean;
  phoneUnreadCount?: number;
  onOpenPhone?: () => void;
  onUndo: () => void;
  onOpenCampaign: () => void;
  onOpenSettings: () => void;
  onCycleTheme: (next: SolThemePref) => void;
}

const THEME_ORDER: SolThemePref[] = ['auto', 'cream', 'lamp'];

export function SoLHeader({
  campaignName,
  lifeSim,
  funds,
  effectiveTheme,
  canUndo,
  phoneUnreadCount = 0,
  onOpenPhone,
  onUndo,
  onOpenCampaign,
  onOpenSettings,
  onCycleTheme,
}: SoLHeaderProps) {
  const themePref: SolThemePref = lifeSim.config.themePref ?? 'auto';
  const nextTheme = THEME_ORDER[(THEME_ORDER.indexOf(themePref) + 1) % THEME_ORDER.length];
  const themeLabel =
    themePref === 'auto'
      ? effectiveTheme === 'lamp'
        ? 'Auto · Lamp'
        : 'Auto'
      : themePref === 'lamp'
        ? 'Lamp'
        : 'Cream';

  const energyPct = percent(lifeSim.energy, lifeSim.maxEnergy);
  const conditionMeta = CONDITION_META[lifeSim.condition];

  return (
    <header
      className="pt-safe relative z-20 shrink-0 border-b px-3 pb-2"
      style={{
        background: 'var(--p-chrome)',
        borderColor: 'var(--p-line)',
        color: 'var(--p-ink)',
      }}
    >
      <div className="flex items-start gap-2.5">
        {/* Tilted desk-calendar date block */}
        <button
          type="button"
          onClick={onOpenCampaign}
          className="sol-desk-calendar pressable flex h-[54px] w-[58px] shrink-0 flex-col items-center justify-center rounded-xl px-1 text-center"
          title={`Switch world (${campaignName})`}
        >
          <span
            className="text-[8.5px] font-extrabold uppercase tracking-[0.12em]"
            style={{ color: 'var(--p-acc)' }}
          >
            {lifeSim.weekday}
          </span>
          <span className="sol-hand text-[22px] leading-5" style={{ color: 'var(--p-ink)' }}>
            {lifeSim.dayOfSeason}
          </span>
          <span className="text-[8px] font-bold uppercase tracking-wider" style={{ color: 'var(--p-mute)' }}>
            {SEASON_LABELS[lifeSim.season]}
          </span>
        </button>

        {/* Right block: top utility row + 4-slot stamps */}
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-1">
            <button
              type="button"
              onClick={onOpenCampaign}
              className="sol-hand truncate text-[17px] leading-5"
              style={{ color: 'var(--p-ink)' }}
            >
              {campaignName}
            </button>
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={() => onCycleTheme(nextTheme)}
                className="sol-chip pressable inline-flex h-7 items-center gap-1 rounded-lg px-1.5 text-[9px] font-bold"
                title={`Theme: ${themeLabel} (tap to cycle Auto / Cream / Lamp)`}
                aria-label={`Paper theme ${themeLabel}`}
              >
                {effectiveTheme === 'lamp' ? <Lamp size={11} /> : <Moon size={11} />}
                <span>{themeLabel}</span>
              </button>
              <button
                type="button"
                onClick={onOpenPhone}
                className="sol-chip pressable relative inline-flex h-7 w-7 items-center justify-center rounded-lg"
                title={phoneUnreadCount > 0 ? `Phone (${phoneUnreadCount} unread)` : 'Phone'}
                aria-label={phoneUnreadCount > 0 ? `Open Phone, ${phoneUnreadCount} unread messages` : 'Open Phone'}
              >
                <Smartphone size={13} />
                {phoneUnreadCount > 0 && (
                  <span
                    className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full border border-white bg-rose-500"
                    aria-hidden
                  />
                )}
              </button>
              <button
                type="button"
                onClick={onUndo}
                disabled={!canUndo}
                className="sol-chip pressable inline-flex h-7 w-7 items-center justify-center rounded-lg disabled:opacity-35"
                title="Undo last turn"
                aria-label="Undo last turn"
              >
                <Undo2 size={13} />
              </button>
              <button
                type="button"
                onClick={onOpenSettings}
                className="sol-chip pressable inline-flex h-7 w-7 items-center justify-center rounded-lg"
                title="Settings"
                aria-label="Open settings"
              >
                <Settings2 size={13} />
              </button>
            </div>
          </div>

          {/* 4-slot stamp row */}
          <div className="mt-1.5 flex items-center gap-1" role="status" aria-label="Time of day">
            {TIME_SLOTS.map((slot) => {
              const active = lifeSim.slot === slot;
              const passed = TIME_SLOTS.indexOf(slot) < TIME_SLOTS.indexOf(lifeSim.slot);
              return (
                <span
                  key={slot}
                  className={cn(
                    'flex-1 rounded-md border px-1 py-0.5 text-center text-[9px] font-bold transition',
                    active && 'sol-accent-pill shadow-xs',
                  )}
                  style={
                    active
                      ? undefined
                      : {
                          background: passed ? 'var(--p-soft)' : 'transparent',
                          borderColor: 'var(--p-line)',
                          color: passed ? 'var(--p-mute)' : 'var(--p-sub)',
                          opacity: passed ? 0.65 : 0.9,
                        }
                  }
                >
                  {SLOT_META[slot].shortLabel}
                  {active && (
                    <span className="ml-0.5 font-mono text-[8px] font-normal">
                      {SLOT_META[slot].timeText}
                    </span>
                  )}
                </span>
              );
            })}
          </div>
        </div>
      </div>

      {/* Weather / Funds / Mood / Energy compact row */}
      <div className="mt-2 flex items-center gap-1.5 text-[10px] font-bold">
        <span className="sol-chip inline-flex h-6 shrink-0 items-center gap-1 rounded-full px-2">
          <WeatherIcon weather={lifeSim.weather} />
          {WEATHER_LABELS[lifeSim.weather]}
        </span>
        <span className="sol-chip inline-flex h-6 shrink-0 items-center gap-1 rounded-full px-2 tabular-nums">
          <Coins size={10} style={{ color: 'var(--p-acc)' }} />
          {funds}
        </span>
        <span
          className="sol-chip inline-flex h-6 shrink-0 items-center gap-1 rounded-full px-2"
          title={conditionMeta.hint}
        >
          <Sparkles size={10} style={{ color: 'var(--p-acc)' }} />
          {conditionMeta.label}
        </span>
        <div
          className="flex min-w-0 flex-1 items-center gap-1.5 pl-1"
          aria-label={`Energy ${lifeSim.energy} of ${lifeSim.maxEnergy}`}
        >
          <span className="shrink-0 text-[9px] uppercase tracking-wider" style={{ color: 'var(--p-mute)' }}>
            En
          </span>
          <div
            className="h-2 min-w-0 flex-1 overflow-hidden rounded-full border"
            style={{ background: 'var(--p-soft)', borderColor: 'var(--p-line)' }}
          >
            <div
              className="h-full rounded-full transition-[width] duration-300"
              style={{
                width: `${energyPct}%`,
                background: energyPct < 30 ? '#c9624b' : 'var(--p-acc)',
              }}
            />
          </div>
          <span className="shrink-0 font-mono text-[9.5px] tabular-nums" style={{ color: 'var(--p-sub)' }}>
            {lifeSim.energy}
          </span>
        </div>
      </div>
    </header>
  );
}

export function SoLPolaroidStrip({
  node,
  residentsHere,
  onOpenMap,
  onInspectNpc,
}: {
  node?: WorldNode;
  residentsHere: Entity[];
  onOpenMap: () => void;
  onInspectNpc?: (npcId: string) => void;
}) {
  if (!node) return null;
  const anySynergy = residentsHere.some(hasSynergy);
  return (
    <div
      className="relative z-10 shrink-0 border-b px-3.5 py-2"
      style={{ background: 'var(--p-paper)', borderColor: 'var(--p-line)' }}
    >
      <div className="sol-polaroid flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left">
        <button
          type="button"
          onClick={onOpenMap}
          className="pressable min-w-0 flex-1 text-left"
        >
          <div className="flex items-center gap-1.5">
            <span className="sol-hand truncate text-[18px] leading-5" style={{ color: 'var(--p-ink)' }}>
              {node.name}
            </span>
            <span
              className="shrink-0 rounded-full px-1.5 py-px text-[8px] font-bold uppercase tracking-wider"
              style={{ background: 'var(--p-soft)', color: 'var(--p-sub)' }}
            >
              0-slot
            </span>
            {anySynergy && (
              <span className="sol-accent-pill inline-flex shrink-0 items-center gap-0.5 rounded-full px-1.5 py-px text-[8px] font-bold">
                <Sparkles size={8} /> Synergy
              </span>
            )}
          </div>
          <p className="mt-0.5 truncate text-[10.5px]" style={{ color: 'var(--p-sub)' }}>
            {residentsHere.length > 0
              ? `Here now: ${residentsHere.map((r) => r.name.split(' ')[0]).join(', ')}`
              : `${node.region} · ${node.description}`}
          </p>
        </button>
        {residentsHere.length > 0 && (
          <div className="flex shrink-0 items-center gap-1" aria-label="Residents at this venue">
            {residentsHere.slice(0, 4).map((npc) => {
              const syn = hasSynergy(npc);
              return (
                <button
                  type="button"
                  key={npc.id}
                  onClick={() => onInspectNpc?.(npc.id)}
                  title={`${npc.name}${syn ? ' (✨ Synergy)' : ''}`}
                  className="pressable relative flex h-7 w-7 items-center justify-center rounded-full border-2 text-[9.5px] font-extrabold text-white shadow-xs"
                  style={{
                    background: npc.accentColor,
                    borderColor: syn ? 'var(--p-acc)' : 'var(--p-card)',
                  }}
                >
                  {npc.monogram}
                  {syn && (
                    <span className="absolute -right-1 -top-1 text-[8px]" aria-hidden>
                      ✨
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
