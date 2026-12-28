import { CheckCircle2, Gift, Sparkles } from 'lucide-react';
import {
  ensureStampCard,
  getStampCount,
  STAMP_KEYS,
  STAMP_META,
  STAMP_REWARD_GOLD,
} from '../../engine/lifeEvents';
import { cn } from '../../lib/utils';
import { GameState } from '../../types/game';

interface WeeklyStampCardProps {
  state: GameState;
  onClaim: () => void;
}

export function WeeklyStampCard({ state, onClaim }: WeeklyStampCardProps) {
  if (!state.lifeSim) return null;
  const card = ensureStampCard(state);
  const count = getStampCount(card);
  const allDone = count >= STAMP_KEYS.length;

  return (
    <section className="sol-card space-y-2.5 rounded-2xl p-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h4 className="text-[10px] font-extrabold uppercase tracking-[0.16em]" style={{ color: 'var(--p-mute)' }}>
            Weekly Stamp Card · Week {card.weekNumber}
          </h4>
          <p className="text-[10px]" style={{ color: 'var(--p-sub)' }}>
            In-game weekly goals — resets every Monday morning.
          </p>
        </div>
        <span className="sol-accent-pill rounded-full px-2 py-0.5 font-mono text-[10px] font-bold">
          {count}/{STAMP_KEYS.length}
        </span>
      </div>

      <div className="grid grid-cols-1 gap-1.5">
        {STAMP_KEYS.map((key) => {
          const done = card.stamps[key];
          const meta = STAMP_META[key];
          return (
            <div
              key={key}
              className="flex items-center justify-between gap-2 rounded-xl border px-2.5 py-2 text-[11px]"
              style={{
                background: done ? 'var(--p-acc-soft)' : 'var(--p-paper)',
                borderColor: done ? 'var(--p-acc)' : 'var(--p-line)',
              }}
            >
              <div className="min-w-0">
                <div className={cn('font-bold', done && 'line-through opacity-80')} style={{ color: 'var(--p-ink)' }}>
                  {meta.label}
                </div>
                <div className="truncate text-[9.5px]" style={{ color: 'var(--p-sub)' }}>
                  {meta.hint}
                </div>
              </div>
              <CheckCircle2
                size={16}
                className="shrink-0"
                style={{ color: done ? 'var(--p-acc)' : 'var(--p-line)' }}
              />
            </div>
          );
        })}
      </div>

      {card.rewardClaimed ? (
        <div className="sol-chip rounded-xl py-2 text-center text-[11px] font-bold">
          <Sparkles size={12} className="mr-1 inline" /> Claimed this week’s stamp bonus!
        </div>
      ) : (
        <button
          type="button"
          disabled={!allDone}
          onClick={onClaim}
          className="sol-accent-btn pressable inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-xl text-xs font-bold disabled:opacity-40"
        >
          <Gift size={14} />
          {allDone
            ? `Claim Reward (+${STAMP_REWARD_GOLD}¢, +Mood, +XP)`
            : `Complete ${STAMP_KEYS.length - count} more for +${STAMP_REWARD_GOLD}¢`}
        </button>
      )}
    </section>
  );
}
