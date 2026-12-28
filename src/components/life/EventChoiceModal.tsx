import { Sparkles } from 'lucide-react';
import { LIFE_STATS_META } from '../../engine/lifeProfile';
import { hapticTap } from '../../platform/haptics';
import { GameState } from '../../types/game';
import { LifeEventDef } from '../../types/lifeSim';
import { BottomSheet } from '../ui/AppUI';

interface EventChoiceModalProps {
  event: LifeEventDef | null;
  state: GameState;
  solTheme: 'cream' | 'lamp';
  onChoose: (eventId: string, choiceId: string) => void;
  onClose: () => void;
}

export function EventChoiceModal({
  event,
  state,
  solTheme,
  onChoose,
  onClose,
}: EventChoiceModalProps) {
  if (!event || !state.lifeSim) return null;
  const npc = event.entityId ? state.entities[event.entityId] : null;
  const kindLabel =
    event.kind === 'heart'
      ? 'Heart Event'
      : event.kind === 'festival'
        ? 'Seasonal Festival'
        : event.kind === 'encounter'
          ? 'Street Encounter'
          : 'Town Event';

  return (
    <div className={`sol-shell sol-theme-${solTheme}`}>
      <BottomSheet
        title={event.title}
        subtitle={`${kindLabel}${npc ? ` · ${npc.name}` : ''}`}
        onClose={onClose}
      >
        <div className="space-y-3.5">
          <div
            className="sol-card rounded-2xl p-4 text-[13px] leading-6"
            style={{ color: 'var(--p-ink)' }}
          >
            {npc && (
              <div className="mb-2 flex items-center gap-2">
                <span
                  className="flex h-8 w-8 items-center justify-center rounded-full text-xs font-extrabold text-white"
                  style={{ background: npc.accentColor }}
                >
                  {npc.monogram}
                </span>
                <span className="sol-hand text-lg" style={{ color: 'var(--p-ink)' }}>
                  {npc.name}
                </span>
              </div>
            )}
            <p>{event.summary}</p>
          </div>

          <div className="space-y-2">
            {event.choices.map((choice) => {
              const req = choice.statCheck;
              const currentLevel = req ? state.lifeSim!.stats[req.stat].level : 99;
              const locked = Boolean(req && currentLevel < req.minLevel);
              return (
                <button
                  key={choice.id}
                  type="button"
                  disabled={locked}
                  onClick={() => {
                    void hapticTap();
                    onChoose(event.id, choice.id);
                    onClose();
                  }}
                  className="sol-card pressable flex w-full flex-col items-start gap-1 rounded-2xl p-3 text-left disabled:opacity-45"
                >
                  <div className="flex w-full items-center justify-between gap-2">
                    <span className="text-xs font-bold" style={{ color: 'var(--p-ink)' }}>
                      {choice.label}
                    </span>
                    <Sparkles size={13} style={{ color: 'var(--p-acc)' }} />
                  </div>
                  <div className="flex flex-wrap gap-1 text-[9.5px] font-bold">
                    {req && (
                      <span
                        className="rounded-full border px-2 py-0.5"
                        style={{
                          borderColor: locked ? '#e11d48' : 'var(--p-acc)',
                          color: locked ? '#e11d48' : 'var(--p-acc)',
                        }}
                      >
                        {LIFE_STATS_META[req.stat].label} Lv {req.minLevel} {locked ? `(You: ${currentLevel})` : '✓'}
                      </span>
                    )}
                    {choice.bondDelta ? (
                      <span className="sol-accent-pill rounded-full px-2 py-0.5">
                        +{choice.bondDelta} Bond
                      </span>
                    ) : null}
                    {choice.moodDelta ? (
                      <span className="sol-chip rounded-full px-2 py-0.5">
                        +{choice.moodDelta} Mood
                      </span>
                    ) : null}
                    {choice.goldDelta ? (
                      <span className="sol-chip rounded-full px-2 py-0.5">
                        +{choice.goldDelta}¢
                      </span>
                    ) : null}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </BottomSheet>
    </div>
  );
}
