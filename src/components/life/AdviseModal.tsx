import { useEffect, useState } from 'react';
import { Heart, MessageCircleHeart, Sparkles, X } from 'lucide-react';
import { getDailyAdvisePrompt } from '../../engine/relationships';
import { cn } from '../../lib/utils';
import { hapticAlert, hapticTap } from '../../platform/haptics';
import { Entity, GameState } from '../../types/game';

export interface AffectionToastData {
  id: number;
  label: string;
  sub?: string;
  tone?: 'positive' | 'negative' | 'neutral';
}

export function AffectionToast({
  toast,
  reduceMotion,
  onDone,
}: {
  toast: AffectionToastData | null;
  reduceMotion: boolean;
  onDone: () => void;
}) {
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(onDone, 2400);
    return () => window.clearTimeout(timer);
  }, [toast, onDone]);

  if (!toast) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        'pointer-events-none fixed left-1/2 top-20 z-[80] -translate-x-1/2 rounded-full border px-4 py-1.5 shadow-lg',
        !reduceMotion && 'dialog-enter',
      )}
      style={{
        background: 'var(--p-card)',
        borderColor: toast.tone === 'negative' ? '#c9624b' : 'var(--p-acc)',
        color: 'var(--p-ink)',
      }}
    >
      <div className="flex items-center gap-1.5 text-xs font-extrabold">
        <Heart
          size={12}
          className={toast.tone === 'negative' ? 'text-rose-500' : ''}
          style={toast.tone === 'negative' ? undefined : { color: 'var(--p-acc)' }}
          fill="currentColor"
        />
        <span>{toast.label}</span>
        {toast.sub && (
          <span className="text-[10px] font-semibold" style={{ color: 'var(--p-sub)' }}>
            · {toast.sub}
          </span>
        )}
      </div>
    </div>
  );
}

export function AdviseModal({
  npc,
  state,
  onAnswer,
  onClose,
}: {
  npc: Entity | null;
  state: GameState;
  onAnswer: (entityId: string, choiceId: string) => void;
  onClose: () => void;
}) {
  const [pickedId, setPickedId] = useState<string | null>(null);
  const lifeSim = state.lifeSim;
  useEffect(() => {
    if (!npc || !lifeSim) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setPickedId(null);
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [npc, lifeSim, onClose]);
  if (!npc || !lifeSim) return null;

  const prompt = getDailyAdvisePrompt(npc, lifeSim.day);
  const showHints = lifeSim.config.showVibeHints !== false;
  const alreadyDone = Boolean(npc.relationship?.dailyAdviseDone);
  const pickedChoice = pickedId ? prompt.choices.find((c) => c.id === pickedId) : undefined;

  function handlePick(choiceId: string, aligned: boolean) {
    if (!npc || alreadyDone || pickedId) return;
    void (aligned ? hapticAlert('success') : hapticTap());
    setPickedId(choiceId);
    onAnswer(npc.id, choiceId);
  }

  return (
    <div
      className="fixed inset-0 z-[65] mx-auto flex w-full max-w-[480px] items-center justify-center bg-black/55 p-4 backdrop-blur-[2px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          setPickedId(null);
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Daily Advise with ${npc.name}`}
        className="sol-card w-full rounded-3xl p-4"
        style={{ background: 'var(--p-paper)', borderColor: 'var(--p-line)', color: 'var(--p-ink)' }}
      >
        <div className="flex items-start gap-3">
          <span
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-lg font-extrabold text-white shadow-sm"
            style={{ background: npc.accentColor }}
          >
            {npc.monogram}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--p-acc)' }}>
              <MessageCircleHeart size={12} /> Daily Advise · 0 slots
            </div>
            <h3 className="sol-hand text-2xl leading-6" style={{ color: 'var(--p-ink)' }}>
              {npc.name}
            </h3>
          </div>
          <button
            type="button"
            onClick={() => {
              setPickedId(null);
              onClose();
            }}
            aria-label="Close advise dialog"
            className="sol-chip flex h-8 w-8 items-center justify-center rounded-full"
          >
            <X size={15} />
          </button>
        </div>

        <p className="mt-3 rounded-2xl border p-3 font-serif text-[14px] leading-6" style={{ background: 'var(--p-card)', borderColor: 'var(--p-line)' }}>
          “{prompt.prompt}”
        </p>

        {pickedChoice ? (
          <div className="mt-3 space-y-3">
            <div className="sol-accent-pill rounded-2xl p-3 text-xs leading-5">
              <strong>{npc.name}:</strong> “{pickedChoice.reply}”
            </div>
            <button
              type="button"
              onClick={() => {
                setPickedId(null);
                onClose();
              }}
              className="sol-accent-btn pressable min-h-10 w-full rounded-xl text-xs font-bold"
            >
              Done
            </button>
          </div>
        ) : alreadyDone ? (
          <div className="mt-3 rounded-xl border p-3 text-xs" style={{ background: 'var(--p-soft)', borderColor: 'var(--p-line)', color: 'var(--p-sub)' }}>
            You already did Advise with {npc.name} today. Come back tomorrow!
          </div>
        ) : (
          <div className="mt-3 space-y-2">
            {prompt.choices.map((choice) => (
              <button
                key={choice.id}
                type="button"
                onClick={() => handlePick(choice.id, choice.aligned)}
                className="sol-card pressable flex w-full items-center justify-between gap-2 rounded-xl px-3.5 py-3 text-left text-xs font-bold"
              >
                <span style={{ color: 'var(--p-ink)' }}>{choice.label}</span>
                {showHints && choice.aligned && (
                  <span className="sol-accent-pill inline-flex shrink-0 items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[9px] font-bold">
                    <Sparkles size={9} /> Vibe
                  </span>
                )}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
