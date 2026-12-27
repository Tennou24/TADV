import {
  ArrowDown,
  ArrowUp,
  Crosshair,
  FlaskConical,
  Footprints,
  Shield,
  Sword,
  Swords,
} from 'lucide-react';
import { canReachBand, GameAction, getItemDef, getSkillDef, getWeaponRange } from '../../engine';
import { cn } from '../../lib/utils';
import { Entity, GameState, WorldPack } from '../../types/game';

interface CombatActionBarProps {
  state: GameState;
  pack: WorldPack;
  player: Entity;
  targetId: string;
  targetName?: string;
  playerBand: 'Melee' | 'Close' | 'Far';
  targetBand: 'Melee' | 'Close' | 'Far';
  dispatch: (action: GameAction) => void;
}

export function CombatActionBar({ state, pack, player, targetId, targetName, playerBand, targetBand, dispatch }: CombatActionBarProps) {
  const weaponRange = getWeaponRange(player, pack);
  const inRange = canReachBand(weaponRange, playerBand, targetBand);
  const consumable = state.inventory.find((entry) => {
    const definition = getItemDef(pack, entry.itemId);
    return definition?.consumableEffect?.usableInCombat && definition.consumableEffect.healHp;
  });
  return (
    <div className="fade-enter">
      <div className="mb-1.5 flex items-center gap-1.5 px-1 text-[9px] font-bold uppercase tracking-[0.13em] text-slate-600">
        <Crosshair size={11} className="text-rose-300/60" />Target <span className="truncate text-rose-200/80">{targetName ?? targetId}</span><span className="ml-auto normal-case tracking-normal text-slate-600">{playerBand} → {targetBand}</span>
      </div>
      <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
        <button type="button" onClick={() => dispatch({ type: 'COMBAT_ATTACK', targetId })} className={cn('pressable inline-flex h-11 shrink-0 items-center gap-1.5 rounded-xl border px-3 text-[11px] font-extrabold', inRange ? 'border-amber-200/30 bg-gradient-to-b from-[#e2ba74] to-[#c99a50] text-[#1b140a]' : 'border-amber-300/25 bg-amber-300/10 text-amber-200')}><Sword size={14} />Attack{!inRange && ' · far'}</button>
        {player.skillIds.map((skillId) => {
          const skill = getSkillDef(pack, skillId);
          if (!skill) return null;
          const cooldown = player.cooldowns[skillId] ?? 0;
          const noMp = player.pools.mp < skill.mpCost;
          const skillTarget = skill.targetType === 'self' ? player.id : targetId;
          return <button type="button" key={skillId} disabled={cooldown > 0 || noMp} onClick={() => dispatch({ type: 'COMBAT_SKILL', skillId, targetId: skillTarget })} className="pressable inline-flex h-11 shrink-0 items-center gap-1.5 rounded-xl border border-sky-300/20 bg-sky-300/[0.07] px-3 text-[10px] font-bold text-sky-200 disabled:opacity-30"><Swords size={13} />{skill.name}<span className="text-sky-300/50">{cooldown > 0 ? `${cooldown}t` : `${skill.mpCost} MP`}</span></button>;
        })}
        {consumable && <button type="button" onClick={() => dispatch({ type: 'USE_ITEM', itemId: consumable.itemId, targetId: player.id })} className="pressable inline-flex h-11 shrink-0 items-center gap-1.5 rounded-xl border border-emerald-300/20 bg-emerald-300/[0.07] px-3 text-[10px] font-bold text-emerald-200"><FlaskConical size={13} />Potion · {consumable.qty}</button>}
        <button type="button" onClick={() => dispatch({ type: 'COMBAT_GUARD' })} className="pressable inline-flex h-11 shrink-0 items-center gap-1.5 rounded-xl border border-blue-300/20 bg-blue-300/[0.07] px-3 text-[10px] font-bold text-blue-200"><Shield size={13} />Guard</button>
        {playerBand !== 'Melee' && <button type="button" onClick={() => dispatch({ type: 'COMBAT_MOVE', direction: 'advance' })} className="pressable inline-flex h-11 shrink-0 items-center gap-1 rounded-xl border border-white/10 bg-white/[0.045] px-3 text-[10px] font-bold text-slate-300"><ArrowUp size={13} />Advance</button>}
        {playerBand !== 'Far' && <button type="button" onClick={() => dispatch({ type: 'COMBAT_MOVE', direction: 'retreat' })} className="pressable inline-flex h-11 shrink-0 items-center gap-1 rounded-xl border border-white/10 bg-white/[0.045] px-3 text-[10px] font-bold text-slate-300"><ArrowDown size={13} />Retreat</button>}
        <button type="button" onClick={() => dispatch({ type: 'COMBAT_FLEE' })} className="pressable inline-flex h-11 shrink-0 items-center gap-1.5 rounded-xl border border-white/[0.08] px-3 text-[10px] font-bold text-slate-500"><Footprints size={13} />Flee</button>
      </div>
    </div>
  );
}
