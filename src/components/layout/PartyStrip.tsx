import { Dices, Sparkles } from 'lucide-react';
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
    <section aria-label="Active scene characters" className="relative z-10 flex shrink-0 items-center gap-2 border-b border-white/[0.07] bg-[#0e131b]/88 px-3 py-1.5">
      <div className="no-scrollbar flex min-w-0 flex-1 items-center gap-2 overflow-x-auto">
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
              className={cn(
                'pressable group relative w-[64px] shrink-0 overflow-hidden rounded-xl p-[2px] transition',
                active
                  ? 'bg-amber-300 shadow-[0_0_16px_rgba(240,207,139,0.35)]'
                  : entity.downed || entity.dead
                    ? 'bg-rose-500'
                    : 'bg-white/12 hover:bg-amber-200/45',
              )}
              title={`Inspect ${entity.name}`}
            >
              <div className="relative overflow-hidden rounded-[10px]">
                <PortraitFrame
                  entity={entity}
                  overrides={portraitOverrides}
                  variant="stage"
                  className="no-role-pill rounded-[10px] border-0"
                />
                <div className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-col items-start bg-gradient-to-t from-black/90 via-black/45 to-transparent px-1.5 pb-1 pt-4">
                  <span className="max-w-full truncate text-[9.5px] font-bold leading-3 tracking-tight text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]">
                    {entity.name.split(' ')[0]}
                  </span>
                  <span className="mt-1 block h-[3px] w-full overflow-hidden rounded-full bg-white/20">
                    <span
                      className={cn('block h-full rounded-full', hpPct < 35 ? 'bg-rose-400' : 'bg-emerald-400')}
                      style={{ width: `${hpPct}%` }}
                    />
                  </span>
                </div>
              </div>
            </button>
          );
        })}
        {!inCombat && node?.ambientNpcs.map((npc) => {
          const entity = { id: npc.id, name: npc.name, role: 'NPC' as const, monogram: npc.name.slice(0, 1), accentColor: '#94a3b8' };
          return (
            <button
              type="button"
              key={npc.id}
              onClick={() => onInspectAmbient(npc)}
              className="pressable group relative w-[64px] shrink-0 overflow-hidden rounded-xl border border-dashed border-slate-500/70 p-[2px] hover:border-amber-200/60"
              title={`Inspect ${npc.name}`}
            >
              <div className="relative overflow-hidden rounded-[9px]">
                <PortraitFrame
                  entity={entity}
                  overrides={portraitOverrides}
                  variant="stage"
                  className="no-role-pill rounded-[9px] border-0"
                />
                <span className="pointer-events-none absolute right-1 top-1 rounded bg-black/65 px-1 py-px text-[7px] font-extrabold uppercase tracking-wider text-slate-200">
                  NPC
                </span>
                <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/40 to-transparent px-1.5 pb-1 pt-3 text-left">
                  <span className="block truncate text-[9.5px] font-semibold leading-3 tracking-tight text-slate-100 drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]">
                    {npc.name.split(' ').at(-1)}
                  </span>
                </div>
              </div>
            </button>
          );
        })}
      </div>
      <button
        type="button"
        onClick={onToggleAutoRoll}
        className={cn(
          'pressable flex h-[54px] w-11 shrink-0 flex-col items-center justify-center gap-0.5 rounded-xl border text-[9px] font-bold',
          autoRoll ? 'border-emerald-400/25 bg-emerald-400/10 text-emerald-300' : 'border-white/10 bg-white/[0.04] text-slate-400',
        )}
        title={autoRoll ? 'Switch to interactive rolls' : 'Switch to automatic rolls'}
      >
        {autoRoll ? <Sparkles size={14} /> : <Dices size={14} />}
        {autoRoll ? 'Auto' : 'Roll'}
      </button>
    </section>
  );
}
