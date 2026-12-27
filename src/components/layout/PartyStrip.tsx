import { Dices, Sparkles, UsersRound } from 'lucide-react';
import { cn, percent } from '../../lib/utils';
import { Entity, PortraitRef, WorldNode } from '../../types/game';
import { PortraitFrame } from '../PortraitFrame';

interface PartyStripProps {
  partyIds: string[];
  entities: Record<string, Entity>;
  node?: WorldNode;
  inCombat: boolean;
  activeTurnId: string | null;
  portraitOverrides: Record<string, PortraitRef>;
  autoRoll: boolean;
  onToggleAutoRoll: () => void;
  onInspectEntity: (entity: Entity) => void;
  onInspectAmbient: (npc: WorldNode['ambientNpcs'][number]) => void;
}

export function PartyStrip({
  partyIds,
  entities,
  node,
  inCombat,
  activeTurnId,
  portraitOverrides,
  autoRoll,
  onToggleAutoRoll,
  onInspectEntity,
  onInspectAmbient,
}: PartyStripProps) {
  return (
    <section aria-label="Active scene characters" className="relative z-10 flex shrink-0 items-center border-b border-white/[0.07] bg-[#0e131b]/85 py-2.5 pl-4">
      <div className="no-scrollbar flex min-w-0 flex-1 items-center gap-2.5 overflow-x-auto pr-2">
        <div className="flex shrink-0 items-center gap-1 pr-0.5 text-slate-600"><UsersRound size={14} /><span className="text-[9px] font-bold uppercase tracking-widest">Cast</span></div>
        {partyIds.map((id) => {
          const entity = entities[id];
          if (!entity) return null;
          const hpPct = percent(entity.pools.hp, entity.derived.max_hp ?? 1);
          const active = inCombat && activeTurnId === entity.id;
          return (
            <button
              type="button"
              key={entity.id}
              onClick={() => onInspectEntity(entity)}
              className={cn('pressable group relative flex w-[62px] shrink-0 flex-col items-center rounded-xl py-0.5', active && 'text-amber-200')}
              title={`Inspect ${entity.name}`}
            >
              <div className={cn('rounded-full p-[2px] transition', active ? 'bg-amber-300 shadow-[0_0_16px_rgba(240,207,139,0.3)]' : entity.downed || entity.dead ? 'bg-rose-500' : 'bg-white/10 group-hover:bg-white/25')}>
                <PortraitFrame entity={entity} overrides={portraitOverrides} variant="mini" className="h-9 w-9 text-xs" />
              </div>
              <span className="mt-1 max-w-full truncate text-[9px] font-bold text-slate-300">{entity.name.split(' ')[0]}</span>
              <span className="mt-0.5 h-0.5 w-7 overflow-hidden rounded-full bg-white/10">
                <span className={cn('block h-full rounded-full', hpPct < 35 ? 'bg-rose-400' : 'bg-emerald-400/80')} style={{ width: `${hpPct}%` }} />
              </span>
            </button>
          );
        })}
        {!inCombat && node?.ambientNpcs.map((npc) => {
          const entity = { id: npc.id, name: npc.name, role: 'NPC' as const, monogram: npc.name.slice(0, 1), accentColor: '#94a3b8' };
          return (
            <button type="button" key={npc.id} onClick={() => onInspectAmbient(npc)} className="pressable group flex w-[62px] shrink-0 flex-col items-center rounded-xl py-0.5" title={`Inspect ${npc.name}`}>
              <div className="rounded-full border border-dashed border-slate-600 p-[2px] group-hover:border-amber-200/50">
                <PortraitFrame entity={entity} overrides={portraitOverrides} variant="mini" className="h-9 w-9 text-xs grayscale-[0.15]" />
              </div>
              <span className="mt-1 max-w-full truncate text-[9px] font-semibold text-slate-500">{npc.name.split(' ').at(-1)}</span>
              <span className="mt-0.5 text-[8px] font-bold uppercase tracking-wider text-slate-700">NPC</span>
            </button>
          );
        })}
      </div>
      <button type="button" onClick={onToggleAutoRoll} className={cn('pressable mr-3 flex h-10 shrink-0 items-center gap-1.5 self-center rounded-xl border px-2.5 text-[10px] font-bold', autoRoll ? 'border-emerald-400/25 bg-emerald-400/10 text-emerald-300' : 'border-white/10 bg-white/[0.04] text-slate-400')} title={autoRoll ? 'Switch to interactive rolls' : 'Switch to automatic rolls'}>
        {autoRoll ? <Sparkles size={14} /> : <Dices size={14} />}
        {autoRoll ? 'Auto' : 'Roll'}
      </button>
    </section>
  );
}
