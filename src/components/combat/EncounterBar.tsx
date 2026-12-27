import { Cross, Swords } from 'lucide-react';
import { Entity, GameState } from '../../types/game';
import { cn, percent } from '../../lib/utils';
import { PortraitFrame } from '../PortraitFrame';

export function EncounterBar({ state, enemies, activeTargetId, onSelectTarget, onOpenStage }: { state: GameState; enemies: Entity[]; activeTargetId: string | null; onSelectTarget: (id: string) => void; onOpenStage: () => void }) {
  if (!state.combat) return null;
  return (
    <section className="shrink-0 border-b border-rose-300/15 bg-rose-400/[0.035] px-3 py-2.5">
      <div className="mb-2 flex items-center gap-2">
        <span className="inline-flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-[0.13em] text-rose-200"><Swords size={13} />Round {state.combat.round}</span>
        <span className="min-w-0 flex-1 truncate text-[10px] text-slate-500">{state.combat.encounterLabel}</span>
        <button type="button" onClick={onOpenStage} className="pressable rounded-lg border border-amber-200/20 bg-amber-200/[0.07] px-2.5 py-1 text-[9px] font-bold text-amber-100">Open stage</button>
      </div>
      <div className="no-scrollbar flex gap-2 overflow-x-auto">
        {enemies.map((enemy) => {
          const hp = percent(enemy.pools.hp, enemy.derived.max_hp ?? 1);
          const selected = activeTargetId === enemy.id;
          const band = state.combat?.turnOrder.find((slot) => slot.entityId === enemy.id)?.band;
          return <button type="button" key={enemy.id} onClick={() => onSelectTarget(enemy.id)} className={cn('pressable flex min-w-[150px] items-center gap-2 rounded-xl border p-2 text-left', selected ? 'border-rose-300/40 bg-rose-300/[0.08]' : 'border-white/[0.07] bg-black/20')}><PortraitFrame entity={enemy} overrides={state.portraitOverrides} variant="mini" className="h-8 w-8 text-[10px]" /><div className="min-w-0 flex-1"><div className="flex items-center gap-1"><span className="truncate text-[10px] font-bold text-slate-200">{enemy.name}</span>{selected && <Cross size={10} className="text-rose-300" />}</div><div className="mt-1 h-1 overflow-hidden rounded-full bg-black/40"><div className="h-full rounded-full bg-rose-400" style={{ width: `${hp}%` }} /></div><div className="mt-1 flex justify-between font-mono text-[8px] text-slate-600"><span>{enemy.pools.hp}/{enemy.derived.max_hp}</span><span>{band}</span></div></div></button>;
        })}
      </div>
    </section>
  );
}
