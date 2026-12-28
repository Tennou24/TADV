import { useEffect, useState } from 'react';
import { BookOpen, Coffee, FastForward, MessageCircleHeart, Sparkles, X } from 'lucide-react';
import { getSceneProfile } from '../../data/sceneProfiles';
import { scoreSceneVibe } from '../../engine/scenePulse';
import { GameState } from '../../types/game';
import { MinigameId } from '../../types/lifeSim';
import { cn } from '../../lib/utils';

interface DateModalProps {
  state: GameState;
  solTheme: 'cream' | 'lamp';
  llmReady: boolean;
  onBeat: (input: { actionId?: string; freeformText?: string }) => void;
  onQuickResolve: () => void;
  onFinish: () => void;
  onLaunchMinigame: (game: MinigameId) => void;
  onNarrateAi?: () => void;
  onClose: () => void;
}

export function DateModal({
  state,
  solTheme,
  llmReady,
  onBeat,
  onQuickResolve,
  onFinish,
  onLaunchMinigame,
  onNarrateAi,
  onClose,
}: DateModalProps) {
  const [note, setNote] = useState('');
  const pulse = state.lifeSim?.activeDate;
  useEffect(() => {
    if (!pulse) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pulse, onClose]);
  if (!pulse) return null;

  const profile = getSceneProfile(pulse.profileId);
  const participants = pulse.entityIds
    .map((id) => state.entities[id])
    .filter((e): e is NonNullable<typeof e> => Boolean(e));
  const vibe = pulse.outcome ?? scoreSceneVibe(pulse);
  const bars = [
    { key: 'progress', label: profile.barLabels.progress, val: pulse.progress, color: 'var(--p-acc)' },
    { key: 'comfort', label: profile.barLabels.comfort, val: pulse.comfort, color: '#5D9B7E' },
    { key: 'intensity', label: profile.barLabels.intensity, val: pulse.intensity, color: '#D08C45' },
    { key: 'energy', label: profile.barLabels.energy, val: pulse.energy, color: '#5D89B3' },
  ];

  const venueGame: MinigameId =
    pulse.venueNodeId === 'hl_cafe' || pulse.venueNodeId === 'hl_home'
      ? 'order_builder'
      : pulse.venueNodeId === 'hl_bookstore' || pulse.venueNodeId === 'hl_library'
        ? 'shelf_match'
        : 'conversation_deck';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={profile.title}
      className={cn('fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 backdrop-blur-[2px] sm:items-center sm:p-4', `sol-shell sol-theme-${solTheme}`)}
    >
      <div
        className="sol-card flex max-h-[88dvh] w-full max-w-[480px] flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl"
        style={{ background: 'var(--p-paper)' }}
      >
        <div className="flex items-center justify-between border-b px-4 py-3" style={{ background: 'var(--p-chrome)', borderColor: 'var(--p-line)' }}>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <Sparkles size={14} style={{ color: 'var(--p-acc)' }} />
              <h3 className="sol-hand truncate text-xl leading-5" style={{ color: 'var(--p-ink)' }}>
                {profile.title} · {participants.map((p) => p.name.split(' ')[0]).join(' & ')}
              </h3>
            </div>
            <p className="text-[10px] font-bold" style={{ color: 'var(--p-sub)' }}>
              Phase {pulse.phase}/4: {profile.phaseNames[pulse.phase]} · Current Vibe: <span className="capitalize">{vibe}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="sol-chip flex h-9 w-9 items-center justify-center rounded-full"
            aria-label="Minimize date panel"
          >
            <X size={16} />
          </button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto p-4">
          {/* 4-bar pulse */}
          <div className="sol-card grid grid-cols-2 gap-2.5 rounded-2xl p-3">
            {bars.map((bar) => (
              <div key={bar.key} className="space-y-1">
                <div className="flex items-center justify-between text-[10px] font-bold" style={{ color: 'var(--p-ink)' }}>
                  <span>{bar.label}</span>
                  <span className="font-mono">{bar.val}</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full border" style={{ background: 'var(--p-soft)', borderColor: 'var(--p-line)' }}>
                  <div className="h-full rounded-full transition-[width]" style={{ width: `${Math.max(4, bar.val)}%`, background: bar.color }} />
                </div>
              </div>
            ))}
          </div>

          {pulse.summary && (
            <div className="rounded-xl border px-3 py-2 text-[11px]" style={{ background: 'var(--p-soft)', borderColor: 'var(--p-line)', color: 'var(--p-ink)' }}>
              {pulse.summary}
            </div>
          )}

          {pulse.minigameResult && (
            <div className="sol-accent-pill rounded-xl px-3 py-2 text-[11px] font-bold">
              Activity bonus: {pulse.minigameResult.score}/100
              {pulse.minigameResult.revealedTag ? ` · Discovered #${pulse.minigameResult.revealedTag}!` : ''}
            </div>
          )}

          {/* Minigame launch chips */}
          {!pulse.completed && !pulse.minigameResult && (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => onLaunchMinigame('conversation_deck')}
                className="sol-chip pressable inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-[11px] font-bold"
              >
                <MessageCircleHeart size={13} style={{ color: 'var(--p-acc)' }} />
                Conversation Deck
              </button>
              {venueGame === 'order_builder' && (
                <button
                  type="button"
                  onClick={() => onLaunchMinigame('order_builder')}
                  className="sol-chip pressable inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-[11px] font-bold"
                >
                  <Coffee size={13} style={{ color: 'var(--p-acc)' }} />
                  Order Builder
                </button>
              )}
              {venueGame === 'shelf_match' && (
                <button
                  type="button"
                  onClick={() => onLaunchMinigame('shelf_match')}
                  className="sol-chip pressable inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-[11px] font-bold"
                >
                  <BookOpen size={13} style={{ color: 'var(--p-acc)' }} />
                  Shelf Match
                </button>
              )}
            </div>
          )}

          {/* Beat choices */}
          {!pulse.completed ? (
            <div className="space-y-2">
              <div className="text-[10px] font-extrabold uppercase tracking-[0.14em]" style={{ color: 'var(--p-mute)' }}>
                Pick a Beat
              </div>
              <div className="grid grid-cols-1 gap-1.5">
                {profile.actions.map((action) => (
                  <button
                    key={action.id}
                    type="button"
                    onClick={() => onBeat({ actionId: action.id })}
                    className="sol-card pressable flex items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-left"
                  >
                    <div>
                      <div className="text-xs font-bold" style={{ color: 'var(--p-ink)' }}>
                        {action.label}
                      </div>
                      <div className="text-[10px]" style={{ color: 'var(--p-sub)' }}>
                        {action.hint}
                      </div>
                    </div>
                    <span className="sol-chip rounded-md px-2 py-0.5 text-[9px] font-bold">
                      {action.energyDelta < 0 ? `${action.energyDelta} En` : 'Wrap'}
                    </span>
                  </button>
                ))}
              </div>

              {/* Freeform cue beat */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!note.trim()) return;
                  onBeat({ freeformText: note.trim() });
                  setNote('');
                }}
                className="flex gap-1.5 pt-1"
              >
                <input
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Or describe your move (matches closest cue)…"
                  className="min-h-10 flex-1 rounded-xl border px-3 text-xs"
                  style={{ background: 'var(--p-card)', borderColor: 'var(--p-line)', color: 'var(--p-ink)' }}
                />
                <button type="submit" className="sol-chip pressable rounded-xl px-3 text-xs font-bold">
                  Do
                </button>
              </form>
            </div>
          ) : (
            <div className="sol-card space-y-2 rounded-2xl p-3.5 text-center">
              <div className="sol-hand text-2xl capitalize" style={{ color: 'var(--p-ink)' }}>
                {vibe} Vibe!
              </div>
              <p className="text-[11px]" style={{ color: 'var(--p-sub)' }}>
                Finish to collect Bond, Mood, unlock Tier 3 hangouts, and advance 1 slot.
              </p>
            </div>
          )}
        </div>

        <div className="flex flex-wrap gap-2 border-t px-4 py-3" style={{ background: 'var(--p-chrome)', borderColor: 'var(--p-line)' }}>
          {!pulse.completed && (
            <button
              type="button"
              onClick={onQuickResolve}
              className="sol-chip pressable inline-flex min-h-10 items-center justify-center gap-1 rounded-xl px-3 text-[11px] font-bold"
            >
              <FastForward size={13} /> Quick Resolve
            </button>
          )}
          {llmReady && onNarrateAi && (
            <button
              type="button"
              onClick={onNarrateAi}
              className="sol-chip pressable inline-flex min-h-10 items-center justify-center gap-1 rounded-xl px-3 text-[11px] font-bold"
            >
              <Sparkles size={13} style={{ color: 'var(--p-acc)' }} /> Narrate Scene (AI)
            </button>
          )}
          <button
            type="button"
            onClick={onFinish}
            className="sol-accent-btn pressable min-h-10 flex-1 rounded-xl px-4 text-xs font-bold"
          >
            {pulse.completed ? 'Finish & Collect Vibe' : 'End & Collect Now'}
          </button>
        </div>
      </div>
    </div>
  );
}
