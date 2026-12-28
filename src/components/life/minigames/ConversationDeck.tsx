import { useEffect, useMemo, useState } from 'react';
import { FastForward, MessageCircleHeart, X } from 'lucide-react';
import { scoreTopicTagForNpc } from '../../../engine/dates';
import { GameState } from '../../../types/game';
import { cn } from '../../../lib/utils';

const TOPIC_POOL = [
  { tag: 'coffee', label: 'Local roasters & pour-over' },
  { tag: 'tea', label: 'Quiet tea rituals' },
  { tag: 'book', label: 'Favorite paperbacks' },
  { tag: 'music', label: 'Late-night vinyl & chords' },
  { tag: 'botanical', label: 'Coastal plants & gardens' },
  { tag: 'fitness', label: 'Morning swim & trails' },
  { tag: 'cozy', label: 'Rainy-day home routines' },
  { tag: 'snack', label: 'Best bakery treats' },
  { tag: 'art', label: 'Sketchbooks & craft' },
];

export function ConversationDeck({
  state,
  npcId,
  solTheme,
  onComplete,
  onCancel,
}: {
  state: GameState;
  npcId: string;
  solTheme: 'cream' | 'lamp';
  onComplete: (score: number) => void;
  onCancel: () => void;
}) {
  const npc = state.entities[npcId];
  const [round, setRound] = useState(0);
  const [totalPts, setTotalPts] = useState(0);
  const [lastReaction, setLastReaction] = useState<string | null>(null);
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

  // Build 3 rounds of 3 cards, always including at least 1 strong tag when available.
  const rounds = useMemo(() => {
    const loved = npc?.lifeProfile?.lovedTags ?? [];
    const liked = npc?.lifeProfile?.likedTags ?? [];
    const goodPool = TOPIC_POOL.filter((t) => loved.includes(t.tag) || liked.includes(t.tag));
    const otherPool = TOPIC_POOL.filter((t) => !loved.includes(t.tag) && !liked.includes(t.tag));
    return [0, 1, 2].map((r) => {
      const a = goodPool[r % Math.max(1, goodPool.length)] ?? TOPIC_POOL[r];
      const b = otherPool[(r * 2) % Math.max(1, otherPool.length)] ?? TOPIC_POOL[(r + 3) % TOPIC_POOL.length];
      const c = otherPool[(r * 2 + 1) % Math.max(1, otherPool.length)] ?? TOPIC_POOL[(r + 6) % TOPIC_POOL.length];
      return [a, b, c].filter((x, i, arr) => x && arr.findIndex((y) => y.tag === x.tag) === i);
    });
  }, [npc]);

  const cards = rounds[round] ?? TOPIC_POOL.slice(0, 3);

  function pick(tag: string) {
    const reaction = scoreTopicTagForNpc(tag, state, npcId);
    const pts = reaction === 'loved' ? 36 : reaction === 'liked' ? 28 : reaction === 'neutral' ? 16 : 6;
    setLastReaction(`${npc?.name.split(' ')[0] ?? 'They'} reacted: ${reaction}!`);
    const nextTotal = totalPts + pts;
    if (round + 1 >= 3) {
      onComplete(Math.min(100, nextTotal));
    } else {
      setTotalPts(nextTotal);
      setRound((r) => r + 1);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Conversation Deck"
      className={cn('fixed inset-0 z-[60] flex items-center justify-center bg-black/55 p-4 backdrop-blur-[2px]', `sol-shell sol-theme-${solTheme}`)}
    >
      <div className="sol-card w-full max-w-[400px] space-y-3 rounded-3xl p-4" style={{ background: 'var(--p-paper)' }}>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <MessageCircleHeart size={16} style={{ color: 'var(--p-acc)' }} />
            <h3 className="sol-hand text-xl" style={{ color: 'var(--p-ink)' }}>
              Conversation Deck ({round + 1}/3)
            </h3>
          </div>
          <button type="button" onClick={onCancel} className="sol-chip flex h-8 w-8 items-center justify-center rounded-full" aria-label="Close Conversation Deck">
            <X size={14} />
          </button>
        </div>

        <p className="text-[11px]" style={{ color: 'var(--p-sub)' }}>
          Pick a topic {npc?.name.split(' ')[0] ?? 'they'}’ll enjoy. Score 70+ to uncover an undiscovered preference!
        </p>

        {lastReaction && (
          <div className="sol-accent-pill rounded-xl px-3 py-1.5 text-[10.5px] font-bold capitalize">
            {lastReaction}
          </div>
        )}

        <div className="space-y-2">
          {cards.map((card) => (
            <button
              key={card.tag}
              type="button"
              onClick={() => pick(card.tag)}
              className="sol-card pressable flex w-full items-center justify-between rounded-xl px-3.5 py-3 text-left text-xs font-bold"
              style={{ color: 'var(--p-ink)' }}
            >
              <span>{card.label}</span>
              <span className="sol-chip rounded-full px-2 py-0.5 text-[9px]">#{card.tag}</span>
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => onComplete(75)}
          className="sol-chip pressable inline-flex min-h-10 w-full items-center justify-center gap-1 rounded-xl text-[11px] font-bold"
        >
          <FastForward size={12} /> Quick Resolve (75)
        </button>
      </div>
    </div>
  );
}
