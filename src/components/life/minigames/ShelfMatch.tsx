import { useEffect, useMemo, useState } from 'react';
import { BookOpen, FastForward, X } from 'lucide-react';
import { cn } from '../../../lib/utils';

const PAIRS = ['Essay', 'Atlas', 'Vinyl', 'Letter'] as const;

export function ShelfMatch({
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
  const deck = useMemo(
    () =>
      [...PAIRS, ...PAIRS].map((label, idx) => ({
        id: `${label}_${idx}`,
        label,
        sortKey: ((idx * 37) % 13),
      })).sort((a, b) => a.sortKey - b.sortKey),
    [],
  );

  const [revealed, setRevealed] = useState<string[]>([]);
  const [matched, setMatched] = useState<string[]>([]);
  const [moves, setMoves] = useState(0);
  const [locked, setLocked] = useState(false);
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

  function flip(id: string) {
    if (locked || revealed.includes(id) || matched.includes(id)) return;
    const nextRev = [...revealed, id];
    setRevealed(nextRev);
    if (nextRev.length === 2) {
      setMoves((m) => m + 1);
      const [a, b] = nextRev.map((rid) => deck.find((c) => c.id === rid)!);
      if (a.label === b.label) {
        const nextMatched = [...matched, a.id, b.id];
        setMatched(nextMatched);
        setRevealed([]);
        if (nextMatched.length === deck.length) {
          const penalty = Math.max(0, moves + 1 - PAIRS.length) * 8;
          onComplete(Math.max(40, 100 - penalty));
        }
      } else {
        setLocked(true);
        setTimeout(() => {
          setRevealed([]);
          setLocked(false);
        }, reduceMotion ? 220 : 500);
      }
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Shelf Match"
      className={cn('fixed inset-0 z-[60] flex items-center justify-center bg-black/55 p-4 backdrop-blur-[2px]', `sol-shell sol-theme-${solTheme}`)}
    >
      <div className="sol-card w-full max-w-[400px] space-y-3 rounded-3xl p-4" style={{ background: 'var(--p-paper)' }}>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <BookOpen size={16} style={{ color: 'var(--p-acc)' }} />
            <h3 className="sol-hand text-xl" style={{ color: 'var(--p-ink)' }}>
              Shelf Match · {moves} moves
            </h3>
          </div>
          <button type="button" onClick={onCancel} className="sol-chip flex h-8 w-8 items-center justify-center rounded-full" aria-label="Close Shelf Match">
            <X size={14} />
          </button>
        </div>

        <p className="text-[11px]" style={{ color: 'var(--p-sub)' }}>
          Pair all 4 matching shelf spines (zero audio, {reduceMotion ? 'static highlight mode' : 'tactile tap'}).
        </p>

        <div className="grid grid-cols-4 gap-2">
          {deck.map((card) => {
            const open = revealed.includes(card.id) || matched.includes(card.id);
            const done = matched.includes(card.id);
            return (
              <button
                key={card.id}
                type="button"
                onClick={() => flip(card.id)}
                className={cn(
                  'pressable flex h-16 items-center justify-center rounded-xl border text-[11px] font-bold',
                  done ? 'sol-accent-pill' : open ? 'sol-card' : 'sol-chip',
                )}
              >
                {open ? card.label : '?'}
              </button>
            );
          })}
        </div>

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
