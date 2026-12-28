import { useEffect, useState } from 'react';
import { Disc3, FastForward, X } from 'lucide-react';
import { cn } from '../../../lib/utils';

const TOTAL_BEATS = 4;

export function RhythmRingTap({
  solTheme,
  reduceMotion = false,
  onComplete,
  onCancel,
}: {
  solTheme: 'cream' | 'lamp';
  reduceMotion?: boolean;
  onComplete: (score: number) => void;
  onCancel: () => void;
}) {
  const [beat, setBeat] = useState(0);
  const [progress, setProgress] = useState(0);
  const [scoreSum, setScoreSum] = useState(0);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onCancel]);

  useEffect(() => {
    if (reduceMotion) return;
    let raf = 0;
    let start = performance.now();
    const tick = (now: number) => {
      const elapsed = (now - start) % 1400;
      setProgress(elapsed / 1400);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [reduceMotion, beat]);

  function handleTap() {
    // Forgiving target zone around 0.55..0.85 (or guaranteed good hit in reduceMotion static pulse mode)
    const dist = reduceMotion ? 0.08 : Math.abs(progress - 0.7);
    const pts = dist <= 0.14 ? 25 : dist <= 0.25 ? 18 : 10;
    setFeedback(pts === 25 ? 'Great!' : pts === 18 ? 'Good!' : 'Nice try');
    const nextSum = scoreSum + pts;
    if (beat + 1 >= TOTAL_BEATS) {
      onComplete(nextSum);
    } else {
      setScoreSum(nextSum);
      setBeat((b) => b + 1);
      setProgress(0);
    }
  }

  const ringScale = reduceMotion ? 1 : Math.max(0.45, 1.35 - progress * 0.9);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Rhythm Ring Tap"
      className={cn('fixed inset-0 z-[60] flex items-center justify-center bg-black/55 p-4 backdrop-blur-[2px]', `sol-shell sol-theme-${solTheme}`)}
    >
      <div className="sol-card w-full max-w-[380px] space-y-3 rounded-3xl p-4 text-center" style={{ background: 'var(--p-paper)' }}>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <Disc3 size={16} style={{ color: 'var(--p-acc)' }} />
            <h3 className="sol-hand text-xl" style={{ color: 'var(--p-ink)' }}>
              Rhythm Ring ({beat + 1}/{TOTAL_BEATS})
            </h3>
          </div>
          <button type="button" onClick={onCancel} className="sol-chip flex h-8 w-8 items-center justify-center rounded-full" aria-label="Close Rhythm Ring Tap">
            <X size={14} />
          </button>
        </div>

        <p className="text-[11px]" style={{ color: 'var(--p-sub)' }}>
          {reduceMotion ? 'Reduced-motion pulse mode — tap in steady cadence.' : 'Tap when the outer ring aligns with the center circle.'}
        </p>

        <button
          type="button"
          onClick={handleTap}
          className="pressable relative mx-auto flex h-44 w-44 items-center justify-center rounded-full"
          aria-label="Tap beat"
        >
          <span
            className="absolute inset-4 rounded-full border-4 transition-transform"
            style={{
              borderColor: 'var(--p-acc)',
              opacity: 0.75,
              transform: `scale(${ringScale})`,
            }}
          />
          <span
            className="flex h-20 w-20 items-center justify-center rounded-full border-2 text-xs font-extrabold"
            style={{
              background: 'var(--p-acc-soft)',
              borderColor: 'var(--p-acc)',
              color: 'var(--p-ink)',
            }}
          >
            TAP
          </span>
        </button>

        {feedback && <div className="sol-hand text-lg" style={{ color: 'var(--p-acc)' }}>{feedback}</div>}

        <button
          type="button"
          onClick={() => onComplete(75)}
          className="sol-chip pressable inline-flex min-h-10 w-full items-center justify-center gap-1 rounded-xl text-[11px] font-bold"
        >
          <FastForward size={12} /> Quick Resolve
        </button>
      </div>
    </div>
  );
}
