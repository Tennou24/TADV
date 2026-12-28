import { CheckCircle2, Lock, Sparkles } from 'lucide-react';
import { getSolWorldEvents } from '../../data/solTemplates';
import { GameState } from '../../types/game';
import { LifeEventDef } from '../../types/lifeSim';

interface EventFlowchartProps {
  entityId: string;
  state: GameState;
  events?: LifeEventDef[];
  onTriggerEvent?: (eventId: string) => void;
}

export function EventFlowchart({
  entityId,
  state,
  events,
  onTriggerEvent,
}: EventFlowchartProps) {
  const life = state.lifeSim;
  const npc = state.entities[entityId];
  if (!life || !npc) return null;

  const worldEvents = events ?? getSolWorldEvents(state);
  const rel = npc.relationship;
  const completed = new Set(life.completedEventIds ?? []);
  const history = life.eventChoiceHistory ?? {};
  const chain = worldEvents
    .filter((e) => e.kind === 'heart' && e.entityId === entityId)
    .sort((a, b) => (a.requiredTier ?? 0) - (b.requiredTier ?? 0));

  if (chain.length === 0) return null;

  return (
    <section className="sol-card space-y-2 rounded-2xl p-3.5">
      <h4 className="text-[10px] font-extrabold uppercase tracking-[0.16em]" style={{ color: 'var(--p-mute)' }}>
        Route Flowchart
      </h4>
      <div className="space-y-1.5">
        {chain.map((ev, idx) => {
          const isDone = completed.has(ev.id);
          const req = ev.requiredTier ?? 2;
          const tier = rel?.tier ?? 0;
          const isAvailable =
            !isDone && Boolean(rel?.met) && (tier >= req || (Boolean(rel?.ready) && tier + 1 === req));
          const chosenLabel = history[ev.id];
          return (
            <div key={ev.id} className="flex items-stretch gap-2.5">
              <div className="flex flex-col items-center pt-1">
                {isDone ? (
                  <CheckCircle2 size={15} style={{ color: 'var(--p-acc)' }} />
                ) : isAvailable ? (
                  <Sparkles size={15} style={{ color: 'var(--p-acc)' }} />
                ) : (
                  <Lock size={14} style={{ color: 'var(--p-mute)' }} />
                )}
                {idx < chain.length - 1 && (
                  <span className="mt-1 w-0.5 flex-1" style={{ background: 'var(--p-line)' }} />
                )}
              </div>
              <div
                className="mb-1 flex-1 rounded-xl border px-3 py-2 text-[11px]"
                style={{
                  background: isDone || isAvailable ? 'var(--p-paper)' : 'var(--p-soft)',
                  borderColor: isAvailable ? 'var(--p-acc)' : 'var(--p-line)',
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold" style={{ color: 'var(--p-ink)' }}>
                    {isDone || isAvailable ? ev.title : `Locked · Tier ${req} Event`}
                  </span>
                  <span className="font-mono text-[9px]" style={{ color: 'var(--p-mute)' }}>
                    T{req}
                  </span>
                </div>
                {isDone && chosenLabel && (
                  <div className="mt-0.5 text-[10px]" style={{ color: 'var(--p-sub)' }}>
                    Route: “{chosenLabel}”
                  </div>
                )}
                {isAvailable && onTriggerEvent && (
                  <button
                    type="button"
                    onClick={() => onTriggerEvent(ev.id)}
                    className="sol-accent-btn pressable mt-1.5 rounded-lg px-2.5 py-1 text-[10px] font-bold"
                  >
                    Open Event
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
