import { useEffect, useState } from 'react';
import { Coffee, FastForward, X } from 'lucide-react';
import { cn } from '../../../lib/utils';

interface Ingredient {
  id: string;
  label: string;
  color: string;
}

const INGREDIENTS: Ingredient[] = [
  { id: 'espresso', label: 'Espresso', color: '#6E473B' },
  { id: 'matcha', label: 'Matcha', color: '#5D9B7E' },
  { id: 'oat_milk', label: 'Oat Milk', color: '#D7C4A3' },
  { id: 'honey', label: 'Sea Honey', color: '#D08C45' },
  { id: 'ice', label: 'Ice', color: '#6BA2C4' },
  { id: 'cinnamon', label: 'Cinnamon', color: '#B06A4B' },
];

const TICKETS: { name: string; need: string[] }[] = [
  { name: 'Iced Honey Latte', need: ['espresso', 'oat_milk', 'ice'] },
  { name: 'Matcha Cloud', need: ['matcha', 'oat_milk', 'honey'] },
  { name: 'Spiced Harbor Brew', need: ['espresso', 'cinnamon', 'honey'] },
];

export function OrderBuilder({
  solTheme,
  onComplete,
  onCancel,
}: {
  solTheme: 'cream' | 'lamp';
  onComplete: (score: number) => void;
  onCancel: () => void;
}) {
  const [round, setRound] = useState(0);
  const [picked, setPicked] = useState<string[]>([]);
  const [hits, setHits] = useState(0);
  const ticket = TICKETS[round];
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

  function toggle(id: string) {
    setPicked((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : prev.length < 3 ? [...prev, id] : prev,
    );
  }

  function submitOrder() {
    const matched = ticket.need.filter((n) => picked.includes(n)).length;
    const nextHits = hits + matched;
    if (round + 1 >= TICKETS.length) {
      const score = Math.round((nextHits / (TICKETS.length * 3)) * 100);
      onComplete(score);
    } else {
      setHits(nextHits);
      setRound((r) => r + 1);
      setPicked([]);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Order Builder"
      className={cn('fixed inset-0 z-[60] flex items-center justify-center bg-black/55 p-4 backdrop-blur-[2px]', `sol-shell sol-theme-${solTheme}`)}
    >
      <div className="sol-card w-full max-w-[400px] space-y-3 rounded-3xl p-4" style={{ background: 'var(--p-paper)' }}>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <Coffee size={16} style={{ color: 'var(--p-acc)' }} />
            <h3 className="sol-hand text-xl" style={{ color: 'var(--p-ink)' }}>
              Order Builder ({round + 1}/{TICKETS.length})
            </h3>
          </div>
          <button type="button" onClick={onCancel} className="sol-chip flex h-8 w-8 items-center justify-center rounded-full" aria-label="Close Order Builder">
            <X size={14} />
          </button>
        </div>

        <div className="rounded-2xl border p-3 text-center" style={{ background: 'var(--p-soft)', borderColor: 'var(--p-line)' }}>
          <div className="text-[10px] font-extrabold uppercase tracking-wider" style={{ color: 'var(--p-mute)' }}>
            Order Ticket
          </div>
          <div className="sol-hand text-2xl" style={{ color: 'var(--p-ink)' }}>
            {ticket.name}
          </div>
          <div className="mt-1.5 flex flex-wrap justify-center gap-1.5">
            {ticket.need.map((n) => (
              <span key={n} className="sol-chip rounded-full px-2 py-0.5 text-[10px] font-bold">
                {INGREDIENTS.find((i) => i.id === n)?.label}
              </span>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          {INGREDIENTS.map((ing) => {
            const selected = picked.includes(ing.id);
            return (
              <button
                key={ing.id}
                type="button"
                onClick={() => toggle(ing.id)}
                className={cn(
                  'pressable flex items-center gap-2 rounded-xl border px-3 py-2.5 text-left text-xs font-bold',
                  selected ? 'sol-accent-pill' : 'sol-card',
                )}
              >
                <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: ing.color }} />
                <span>{ing.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => onComplete(75)}
            className="sol-chip pressable inline-flex min-h-10 items-center justify-center gap-1 rounded-xl px-3 text-[11px] font-bold"
          >
            <FastForward size={12} /> Quick Resolve
          </button>
          <button
            type="button"
            disabled={picked.length !== 3}
            onClick={submitOrder}
            className="sol-accent-btn pressable min-h-10 flex-1 rounded-xl text-xs font-bold disabled:opacity-40"
          >
            Serve ({picked.length}/3)
          </button>
        </div>
      </div>
    </div>
  );
}
