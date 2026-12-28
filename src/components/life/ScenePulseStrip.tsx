import { useState } from 'react';
import { ChevronDown, ChevronUp, EyeOff, FastForward, Flame, Sparkles, X } from 'lucide-react';
import { getSceneProfile } from '../../data/sceneProfiles';
import { Entity } from '../../types/game';
import { ActiveExplicitSceneState, BeatLength, ExplicitPacing, ScenePulseState } from '../../types/lifeSim';
import { cn } from '../../lib/utils';

interface ScenePulseStripProps {
  pulse?: ScenePulseState | null;
  explicitScene?: ActiveExplicitSceneState | null;
  entities?: Record<string, Entity>;
  visible: boolean;
  onOpenDate?: () => void;
  onQuickResolve?: () => void;
  onToggleVisible: () => void;
  onSetExplicitPrefs?: (patch: { beatLength?: BeatLength; pacing?: ExplicitPacing }) => void;
  onEndExplicitScene?: () => void;
}

const HEAT_LABELS = ['Non-sexual', 'Tension', 'Foreplay', 'Main Act'];

export function ScenePulseStrip({
  pulse,
  explicitScene,
  entities = {},
  visible,
  onOpenDate,
  onQuickResolve,
  onToggleVisible,
  onSetExplicitPrefs,
  onEndExplicitScene,
}: ScenePulseStripProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [showHints, setShowHints] = useState(false);

  if (explicitScene) {
    if (!visible) {
      return (
        <div className="sol-explicit-strip flex items-center justify-between border-b px-3 py-1 text-[10px]">
          <span className="font-bold">Explicit scene active (Heat {explicitScene.heat}/3)</span>
          <div className="flex items-center gap-2">
            <button type="button" onClick={onToggleVisible} className="font-bold text-[#f2aa8d] underline">
              Show bars
            </button>
            {onEndExplicitScene && (
              <button type="button" onClick={onEndExplicitScene} className="font-bold text-[#d8c4b0] underline">
                Wrap
              </button>
            )}
          </div>
        </div>
      );
    }
    const phaseName = getSceneProfile('explicit').phaseNames[explicitScene.phase];
    const partners = explicitScene.partnerIds.map((id) => entities[id]).filter(Boolean);
    return (
      <div className="sol-explicit-strip border-b px-3 py-2 text-[10px]">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            className="inline-flex items-center gap-1 font-bold text-[#ffe5d8]"
          >
            <Flame size={11} className="text-[#e9967a]" />
            <span>Round {explicitScene.round}</span>
            <span className="rounded-full border border-[#e9967a]/40 bg-[#4a2620] px-1.5 py-px text-[9px] font-bold">
              {phaseName}
            </span>
            <span className="rounded-full bg-black/35 px-1.5 py-px font-mono text-[9px] text-[#f2b399]">
              Heat {explicitScene.heat}/3 · {HEAT_LABELS[explicitScene.heat]}
            </span>
            {collapsed ? <ChevronDown size={12} /> : <ChevronUp size={12} />}
          </button>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setShowHints((h) => !h)}
              className={cn(
                'rounded-md border px-1.5 py-0.5 text-[9px] font-bold',
                showHints ? 'border-[#e9967a] bg-[#e9967a]/25 text-white' : 'border-white/15 bg-black/25 text-[#d8c4b0]',
              )}
            >
              Pace
            </button>
            {onEndExplicitScene && (
              <button
                type="button"
                onClick={onEndExplicitScene}
                className="inline-flex items-center gap-0.5 rounded-md border border-white/15 bg-black/30 px-1.5 py-0.5 text-[9px] font-bold text-[#f2d8cb]"
                title="Player-initiated wrap / skip"
              >
                <X size={9} /> Wrap
              </button>
            )}
            <button
              type="button"
              onClick={onToggleVisible}
              className="rounded-md p-0.5 text-[#c7b0a0]"
              aria-label="Hide ScenePulse strip"
            >
              <EyeOff size={11} />
            </button>
          </div>
        </div>

        {!collapsed && (
          <>
            <div className="mt-1.5 grid grid-cols-2 gap-1.5">
              <div className="space-y-0.5">
                <div className="flex items-center justify-between text-[8.5px] font-bold text-[#f2d8cb]">
                  <span>Your Arousal (org {explicitScene.orgasmCount.player})</span>
                  <span className="font-mono">{explicitScene.playerArousal}</span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-black/40">
                  <div className="h-full rounded-full bg-[#e9967a] transition-[width]" style={{ width: `${Math.max(3, explicitScene.playerArousal)}%` }} />
                </div>
              </div>
              {partners.map((p) => {
                const val = explicitScene.partnerArousal[p.id] ?? 0;
                const org = explicitScene.orgasmCount.partners[p.id] ?? 0;
                return (
                  <div key={p.id} className="space-y-0.5">
                    <div className="flex items-center justify-between text-[8.5px] font-bold text-[#f2d8cb]">
                      <span className="truncate">{p.name.split(' ')[0]} (org {org})</span>
                      <span className="font-mono">{val}</span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-black/40">
                      <div className="h-full rounded-full bg-[#d65d6a] transition-[width]" style={{ width: `${Math.max(3, val)}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="mt-1.5 grid grid-cols-3 gap-1.5">
              {[
                { label: 'Sync', val: explicitScene.sync, color: '#5D9B7E' },
                { label: 'Heat', val: Math.round((explicitScene.heat / 3) * 100), color: '#D08C45' },
                { label: 'Stamina', val: explicitScene.stamina, color: '#5D89B3' },
              ].map((b) => (
                <div key={b.label} className="space-y-0.5">
                  <div className="flex items-center justify-between text-[8.5px] font-bold text-[#d8c4b0]">
                    <span>{b.label}</span>
                    <span className="font-mono">{b.label === 'Heat' ? `${explicitScene.heat}/3` : b.val}</span>
                  </div>
                  <div className="h-1 overflow-hidden rounded-full bg-black/40">
                    <div className="h-full rounded-full transition-[width]" style={{ width: `${Math.max(4, b.val)}%`, background: b.color }} />
                  </div>
                </div>
              ))}
            </div>
            {showHints && onSetExplicitPrefs && (
              <div className="mt-1.5 flex flex-wrap items-center gap-2 border-t border-white/10 pt-1.5 text-[9px]">
                <label className="inline-flex items-center gap-1 text-[#d8c4b0]">
                  Beat:
                  <select
                    value={explicitScene.beatLength}
                    onChange={(e) => onSetExplicitPrefs({ beatLength: e.target.value as BeatLength })}
                    className="rounded border border-white/15 bg-black/40 px-1 py-0.5 text-[9px] text-white"
                  >
                    <option value="short">Short</option>
                    <option value="standard">Standard</option>
                    <option value="long">Long</option>
                  </select>
                </label>
                <label className="inline-flex items-center gap-1 text-[#d8c4b0]">
                  Pacing:
                  <select
                    value={explicitScene.pacing}
                    onChange={(e) => onSetExplicitPrefs({ pacing: e.target.value as ExplicitPacing })}
                    className="rounded border border-white/15 bg-black/40 px-1 py-0.5 text-[9px] text-white"
                  >
                    <option value="slow_burn">Slow burn</option>
                    <option value="natural">Natural</option>
                    <option value="direct">Direct</option>
                  </select>
                </label>
              </div>
            )}
          </>
        )}
      </div>
    );
  }

  if (!pulse) return null;
  const profile = getSceneProfile(pulse.profileId);

  if (!visible) {
    return (
      <div className="flex items-center justify-between border-b px-3 py-1 text-[10px]" style={{ background: 'var(--p-soft)', borderColor: 'var(--p-line)', color: 'var(--p-sub)' }}>
        <span className="font-bold">Scene active ({profile.title})</span>
        <div className="flex items-center gap-2">
          <button type="button" onClick={onToggleVisible} className="font-bold underline" style={{ color: 'var(--p-acc)' }}>
            Show bars
          </button>
          {onOpenDate && (
            <button type="button" onClick={onOpenDate} className="font-bold underline" style={{ color: 'var(--p-acc)' }}>
              Open
            </button>
          )}
        </div>
      </div>
    );
  }

  const bars = [
    { key: 'progress', label: profile.barLabels.progress, val: pulse.progress, color: 'var(--p-acc)' },
    { key: 'comfort', label: profile.barLabels.comfort, val: pulse.comfort, color: '#5D9B7E' },
    { key: 'intensity', label: profile.barLabels.intensity, val: pulse.intensity, color: '#D08C45' },
    { key: 'energy', label: profile.barLabels.energy, val: pulse.energy, color: '#5D89B3' },
  ];

  return (
    <div
      className="border-b px-3 py-2 text-[10px]"
      style={{ background: 'var(--p-chrome)', borderColor: 'var(--p-line)' }}
    >
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setCollapsed((c) => !c)}
          className="inline-flex items-center gap-1 font-bold"
          style={{ color: 'var(--p-ink)' }}
        >
          <Sparkles size={11} style={{ color: 'var(--p-acc)' }} />
          <span className="sol-hand text-sm leading-none">{profile.title}</span>
          <span className="sol-chip rounded-full px-1.5 py-px text-[9px] font-bold">
            {profile.phaseNames[pulse.phase]}
          </span>
          {collapsed ? <ChevronDown size={12} /> : <ChevronUp size={12} />}
        </button>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setShowHints((h) => !h)}
            className={cn('sol-chip rounded-md px-1.5 py-0.5 text-[9px] font-bold', showHints && 'sol-accent-pill')}
          >
            Hints
          </button>
          {onQuickResolve && (
            <button
              type="button"
              onClick={onQuickResolve}
              className="sol-chip inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[9px] font-bold"
              title="Quick Resolve"
            >
              <FastForward size={9} /> Quick
            </button>
          )}
          {onOpenDate && (
            <button
              type="button"
              onClick={onOpenDate}
              className="sol-accent-btn rounded-md px-2 py-0.5 text-[9px] font-bold"
            >
              Beats
            </button>
          )}
          <button
            type="button"
            onClick={onToggleVisible}
            className="rounded-md p-0.5"
            style={{ color: 'var(--p-mute)' }}
            aria-label="Hide ScenePulse strip"
          >
            <EyeOff size={11} />
          </button>
        </div>
      </div>

      {!collapsed && (
        <>
          <div className="mt-1.5 grid grid-cols-4 gap-1.5">
            {bars.map((bar) => (
              <div key={bar.key} className="space-y-0.5">
                <div className="flex items-center justify-between text-[8.5px] font-bold" style={{ color: 'var(--p-sub)' }}>
                  <span className="truncate">{bar.label}</span>
                  <span className="font-mono">{bar.val}</span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full border" style={{ background: 'var(--p-soft)', borderColor: 'var(--p-line)' }}>
                  <div
                    className="h-full rounded-full transition-[width]"
                    style={{ width: `${Math.max(4, bar.val)}%`, background: bar.color }}
                  />
                </div>
              </div>
            ))}
          </div>
          {showHints && (
            <div className="mt-1.5 text-[9.5px] leading-3.5" style={{ color: 'var(--p-sub)' }}>
              {profile.buildDirectives(pulse).slice(1, 3).join(' ')}
            </div>
          )}
        </>
      )}
    </div>
  );
}
