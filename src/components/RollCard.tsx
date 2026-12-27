import { useState } from 'react';
import { Dices, ShieldCheck, Sparkles, X } from 'lucide-react';
import { AdvantageMode, PendingRollRequest } from '../types/game';
import { cn } from '../lib/utils';
import { ActionButton, IconButton } from './ui/AppUI';

interface RollCardProps {
  request: PendingRollRequest;
  onRoll: (advantageMode: AdvantageMode, enabledModifierIds: string[]) => void;
  onCancel: () => void;
}

export function RollCard({ request, onRoll, onCancel }: RollCardProps) {
  const [advantage, setAdvantage] = useState<AdvantageMode>(request.advantageMode);
  const [enabledIds, setEnabledIds] = useState<string[]>(() => request.optionalModifiers.filter((modifier) => modifier.enabled).map((modifier) => modifier.id));
  const isD20 = request.formula.toLowerCase().includes('d20');

  return (
    <section aria-label="Dice check" className="dialog-enter mx-3 mb-2 overflow-hidden rounded-2xl border border-amber-200/25 bg-[#171a21]/95 shadow-[0_18px_50px_rgba(0,0,0,0.45)] backdrop-blur-xl">
      <div className="h-px bg-gradient-to-r from-transparent via-amber-200/60 to-transparent" />
      <div className="p-4">
        <div className="flex items-start gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-amber-200/20 bg-amber-200/[0.07] text-amber-200"><Dices size={22} /></span>
          <div className="min-w-0 flex-1"><div className="text-[9px] font-extrabold uppercase tracking-[0.18em] text-amber-200/60">The dice decide</div><h3 className="mt-0.5 font-serif text-xl font-semibold text-white">{request.label}</h3><div className="mt-1.5 flex flex-wrap items-center gap-2"><span className="rounded-md bg-black/30 px-2 py-1 font-mono text-[11px] font-bold text-amber-100">{request.formula}</span>{request.dc !== undefined && <span className="text-[10px] font-bold text-slate-400">Difficulty {request.dc}</span>}<span className="text-[9px] text-slate-600">Critical {request.critThreshold}+</span></div></div>
          <IconButton label="Cancel roll" size="sm" onClick={onCancel} className="border-transparent bg-transparent"><X size={16} /></IconButton>
        </div>

        {isD20 && <div className="mt-4 grid grid-cols-3 gap-2">{(['normal', 'advantage', 'disadvantage'] as const).map((mode) => <button type="button" key={mode} onClick={() => setAdvantage(mode)} aria-pressed={advantage === mode} className={cn('pressable min-h-11 rounded-xl border px-2 text-[10px] font-bold capitalize', advantage === mode ? mode === 'advantage' ? 'border-emerald-300/30 bg-emerald-300/10 text-emerald-200' : mode === 'disadvantage' ? 'border-rose-300/30 bg-rose-300/10 text-rose-200' : 'border-amber-200/30 bg-amber-200/10 text-amber-100' : 'border-white/[0.08] bg-black/20 text-slate-500')}>{mode === 'normal' ? 'Normal' : mode === 'advantage' ? 'Advantage' : 'Disadvantage'}<span className="mt-0.5 block font-mono text-[8px] font-normal opacity-60">{mode === 'normal' ? '1d20' : mode === 'advantage' ? '2d20 kh1' : '2d20 kl1'}</span></button>)}</div>}

        {request.optionalModifiers.length > 0 && <div className="mt-3"><div className="mb-2 flex items-center gap-1.5 text-[9px] font-bold uppercase tracking-wider text-slate-600"><ShieldCheck size={11} />Situational modifiers</div><div className="flex flex-wrap gap-2">{request.optionalModifiers.map((modifier) => {
          const active = enabledIds.includes(modifier.id);
          return <button type="button" key={modifier.id} onClick={() => setEnabledIds((ids) => active ? ids.filter((id) => id !== modifier.id) : [...ids, modifier.id])} aria-pressed={active} className={cn('pressable min-h-9 rounded-lg border px-3 text-[10px] font-semibold', active ? 'border-sky-300/30 bg-sky-300/10 text-sky-200' : 'border-white/[0.08] bg-black/20 text-slate-500')}>{active ? '✓ ' : '+ '}{modifier.label}</button>;
        })}</div></div>}

        <ActionButton variant="primary" onClick={() => onRoll(advantage, enabledIds)} className="mt-4 min-h-12 w-full text-sm"><Sparkles size={17} />Roll {advantage === 'normal' ? 'the dice' : `with ${advantage}`}</ActionButton>
      </div>
    </section>
  );
}
