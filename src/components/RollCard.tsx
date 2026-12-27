import { useState } from 'react';
import { AdvantageMode, PendingRollRequest } from '../types/game';

interface RollCardProps {
  request: PendingRollRequest;
  onRoll: (advantageMode: AdvantageMode, enabledModifierIds: string[]) => void;
  onCancel: () => void;
}

export function RollCard({ request, onRoll, onCancel }: RollCardProps) {
  const [advMode, setAdvMode] = useState<AdvantageMode>(request.advantageMode);
  const [enabledIds, setEnabledIds] = useState<string[]>(() =>
    request.optionalModifiers.filter((m) => m.enabled).map((m) => m.id),
  );

  const toggleMod = (id: string) => {
    setEnabledIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const isD20 = request.formula.toLowerCase().includes('d20');

  return (
    <div className="mx-3 mb-2 rounded-2xl border border-amber-500/40 bg-slate-900/95 p-3.5 shadow-xl shadow-black/40 backdrop-blur">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-wider text-amber-400">
            Tap-to-Roll Check
          </div>
          <div className="text-sm font-semibold text-white">{request.label}</div>
          <div className="mt-0.5 text-xs text-slate-300">
            <span className="font-mono text-amber-200">{request.formula}</span>
            {request.dc !== undefined && (
              <span className="ml-2 rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[11px] text-slate-200">
                DC {request.dc}
              </span>
            )}
            <span className="ml-2 text-slate-400">Crit {request.critThreshold}+</span>
          </div>
        </div>
        <button
          onClick={onCancel}
          className="rounded-lg px-2 py-1 text-xs text-slate-400 hover:bg-slate-800 hover:text-white"
        >
          Cancel
        </button>
      </div>

      {isD20 && (
        <div className="mt-3 flex gap-1.5">
          {(['normal', 'advantage', 'disadvantage'] as AdvantageMode[]).map((mode) => (
            <button
              key={mode}
              onClick={() => setAdvMode(mode)}
              className={`flex-1 rounded-xl border px-2 py-1.5 text-xs font-medium capitalize transition ${
                advMode === mode
                  ? mode === 'advantage'
                    ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-200'
                    : mode === 'disadvantage'
                      ? 'border-rose-400/60 bg-rose-500/20 text-rose-200'
                      : 'border-amber-400/60 bg-amber-500/20 text-amber-100'
                  : 'border-slate-700/80 bg-slate-800/60 text-slate-300'
              }`}
            >
              {mode === 'advantage' ? 'Adv (2d20kh1)' : mode === 'disadvantage' ? 'Dis (2d20kl1)' : 'Normal'}
            </button>
          ))}
        </div>
      )}

      {request.optionalModifiers.length > 0 && (
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {request.optionalModifiers.map((mod) => {
            const active = enabledIds.includes(mod.id);
            return (
              <button
                key={mod.id}
                onClick={() => toggleMod(mod.id)}
                className={`rounded-full border px-2.5 py-1 text-xs transition ${
                  active
                    ? 'border-sky-400/60 bg-sky-500/20 text-sky-200'
                    : 'border-slate-700 bg-slate-800/70 text-slate-400'
                }`}
              >
                {active ? '✓ ' : '+ '}
                {mod.label}
              </button>
            );
          })}
        </div>
      )}

      <button
        onClick={() => onRoll(advMode, enabledIds)}
        className="mt-3 w-full rounded-xl bg-amber-500 px-4 py-2.5 text-sm font-bold text-slate-950 shadow active:scale-[0.99] transition hover:bg-amber-400"
      >
        🎲 Roll {advMode === 'advantage' ? 'with Advantage' : advMode === 'disadvantage' ? 'with Disadvantage' : 'Now'}
      </button>
    </div>
  );
}
