import { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Crosshair,
  Flag,
  FlaskConical,
  Footprints,
  HeartPulse,
  Shield,
  Sword,
  Swords,
  VolumeX,
} from 'lucide-react';
import { canReachBand, GameAction, getItemDef, getSkillDef, getWeaponRange, isEntitySilenced } from '../../engine';
import { cn } from '../../lib/utils';
import { Entity, GameState, WorldPack } from '../../types/game';
import { Ruleset } from '../../types/ruleset';

interface CombatActionBarProps {
  state: GameState;
  pack: WorldPack;
  ruleset?: Ruleset;
  player: Entity;
  targetId: string;
  targetName?: string;
  selectedAllyId?: string | null;
  onSelectAlly?: (id: string) => void;
  playerBand: 'Melee' | 'Close' | 'Far';
  targetBand: 'Melee' | 'Close' | 'Far';
  movedThisTurn?: boolean;
  onYield?: () => void;
  dispatch: (action: GameAction) => void;
}

export function CombatActionBar({
  state,
  pack,
  ruleset,
  player,
  targetId,
  targetName,
  selectedAllyId,
  onSelectAlly,
  playerBand,
  targetBand,
  movedThisTurn = false,
  onYield,
  dispatch,
}: CombatActionBarProps) {
  const [itemsOpen, setItemsOpen] = useState(false);

  const partyAllies = useMemo(
    () =>
      state.partyIds
        .map((id) => state.entities[id])
        .filter((e): e is Entity => Boolean(e && !e.dead)),
    [state.partyIds, state.entities],
  );

  const lowestHpAlly = useMemo(() => {
    return [...partyAllies].sort((a, b) => {
      if (a.downed !== b.downed) return a.downed ? -1 : 1;
      const pctA = a.pools.hp / Math.max(1, a.derived.max_hp ?? 1);
      const pctB = b.pools.hp / Math.max(1, b.derived.max_hp ?? 1);
      return pctA - pctB;
    })[0];
  }, [partyAllies]);

  const activeAllyId =
    selectedAllyId && partyAllies.some((a) => a.id === selectedAllyId)
      ? selectedAllyId
      : lowestHpAlly?.id ?? player.id;
  const activeAlly = partyAllies.find((a) => a.id === activeAllyId) ?? player;

  const weaponRange = getWeaponRange(player, pack);
  const inRange = canReachBand(weaponRange, playerBand, targetBand);
  const isSilenced = ruleset
    ? isEntitySilenced(player, ruleset)
    : player.statuses.some((s) => s.key === 'silenced');

  const usableConsumables = useMemo(
    () =>
      state.inventory
        .map((entry) => ({ entry, def: getItemDef(pack, entry.itemId) }))
        .filter((x): x is { entry: { itemId: string; qty: number }; def: NonNullable<ReturnType<typeof getItemDef>> } =>
          Boolean(x.entry.qty > 0 && x.def?.consumableEffect?.usableInCombat),
        ),
    [state.inventory, pack],
  );

  const skillIds = player.equippedSkillIds?.length ? player.equippedSkillIds : player.skillIds;
  const hasAllyTargetSkill = skillIds.some((id) => {
    const s = getSkillDef(pack, id, state.combat, player);
    return s?.targetType === 'single_ally';
  });

  const canOfferYield =
    Boolean(onYield) &&
    (state.combat?.stakes === 'non_lethal' ||
      Object.values(state.combat?.enemies ?? {}).some((e) => !e.dead && e.threatTier === 'overwhelming'));

  return (
    <div className="fade-enter">
      {/* Compact Target Header */}
      <div className="mb-1.5 flex items-center gap-1.5 px-1 text-[9px] font-bold uppercase tracking-[0.13em] text-slate-500">
        <Crosshair size={11} className="text-rose-300/70" />
        <span className="truncate text-rose-200/85">{targetName ?? targetId}</span>
        {isSilenced && (
          <span className="inline-flex items-center gap-0.5 rounded border border-indigo-400/40 bg-indigo-500/20 px-1 py-px text-[8px] text-indigo-200">
            <VolumeX size={9} />Silenced
          </span>
        )}
        <span className="ml-auto normal-case tracking-normal text-slate-500">
          {playerBand} → {targetBand}
        </span>
      </div>

      {/* Compact 1-tap Ally Selector Strip (shown when healing/items matter) */}
      {(hasAllyTargetSkill || itemsOpen) && partyAllies.length > 1 && (
        <div className="no-scrollbar mb-1.5 flex items-center gap-1 overflow-x-auto px-0.5">
          <span className="inline-flex shrink-0 items-center gap-1 text-[9px] font-bold uppercase tracking-wider text-emerald-300/80">
            <HeartPulse size={10} />Ally:
          </span>
          {partyAllies.map((ally) => {
            const selected = ally.id === activeAllyId;
            return (
              <button
                key={ally.id}
                type="button"
                onClick={() => onSelectAlly?.(ally.id)}
                className={cn(
                  'pressable inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[9px] font-semibold',
                  selected
                    ? 'border-emerald-300/70 bg-emerald-500/25 text-emerald-100'
                    : ally.downed
                      ? 'border-rose-400/50 bg-rose-950/60 text-rose-200'
                      : 'border-white/10 bg-white/[0.04] text-slate-300',
                )}
              >
                <span className="max-w-[64px] truncate">{ally.name.split(' ')[0]}</span>
                <span className="font-mono opacity-80">
                  {ally.downed ? 'DOWN' : `${ally.pools.hp}/${ally.derived.max_hp}`}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Expandable Consumables Tray */}
      {itemsOpen && usableConsumables.length > 0 && (
        <div className="no-scrollbar mb-1.5 flex gap-1.5 overflow-x-auto rounded-xl border border-emerald-300/20 bg-emerald-950/30 p-1.5">
          {usableConsumables.map(({ entry, def }) => {
            const eff = def.consumableEffect!;
            const isPartyWide = Boolean(eff.guaranteedFlee || eff.dropThreatPct);
            const targetLabel = isPartyWide ? 'Self' : activeAlly.name.split(' ')[0];
            const tag = eff.revivesDowned
              ? 'Revive'
              : eff.guaranteedFlee
                ? 'Escape'
                : eff.healHp
                  ? `+${eff.healHp} HP`
                  : eff.healMp
                    ? `+${eff.healMp} MP`
                    : eff.cleanseStatuses?.length
                      ? 'Cleanse'
                      : 'Use';
            return (
              <button
                key={entry.itemId}
                type="button"
                onClick={() => {
                  dispatch({
                    type: 'USE_ITEM',
                    itemId: entry.itemId,
                    targetId: isPartyWide ? player.id : activeAllyId,
                  });
                  setItemsOpen(false);
                }}
                className="pressable inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-emerald-300/30 bg-emerald-500/15 px-2.5 py-1.5 text-[10px] font-bold text-emerald-100"
              >
                <FlaskConical size={12} />
                <span>{def.name}</span>
                <span className="font-mono text-[9px] text-emerald-300/80">
                  {tag} · ×{entry.qty}{!isPartyWide ? ` → ${targetLabel}` : ''}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Action Buttons Row */}
      <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
        <button
          type="button"
          onClick={() => dispatch({ type: 'COMBAT_ATTACK', targetId })}
          className={cn(
            'pressable inline-flex h-11 shrink-0 items-center gap-1.5 rounded-xl border px-3 text-[11px] font-extrabold',
            inRange
              ? 'border-amber-200/30 bg-gradient-to-b from-[#e2ba74] to-[#c99a50] text-[#1b140a]'
              : 'border-amber-300/25 bg-amber-300/10 text-amber-200',
          )}
        >
          <Sword size={14} />
          Attack{!inRange && ' · far'}
        </button>

        {skillIds.map((skillId) => {
          const skill = getSkillDef(pack, skillId, state.combat, player);
          if (!skill) return null;
          const cooldown = player.cooldowns[skillId] ?? 0;
          const noMp = player.pools.mp < skill.mpCost;
          const silencedBlock = skill.mpCost > 0 && isSilenced;
          const offensive = skill.targetType === 'single_enemy';
          const skillInRange = !offensive || canReachBand(skill.range, playerBand, targetBand);
          const skillTarget =
            skill.targetType === 'self'
              ? player.id
              : skill.targetType === 'single_ally' || skill.targetType === 'all_allies'
                ? activeAllyId
                : targetId;
          const isAllySkill = skill.targetType === 'single_ally' || skill.targetType === 'all_allies';

          return (
            <button
              type="button"
              key={skillId}
              disabled={cooldown > 0 || noMp || silencedBlock}
              onClick={() => dispatch({ type: 'COMBAT_SKILL', skillId, targetId: skillTarget })}
              className={cn(
                'pressable inline-flex h-11 shrink-0 items-center gap-1.5 rounded-xl border px-3 text-[10px] font-bold disabled:opacity-30',
                isAllySkill
                  ? 'border-emerald-300/25 bg-emerald-300/[0.08] text-emerald-200'
                  : !skillInRange
                    ? 'border-sky-300/15 bg-sky-300/[0.03] text-sky-300/60'
                    : 'border-sky-300/20 bg-sky-300/[0.07] text-sky-200',
              )}
              title={skill.description}
            >
              <Swords size={13} />
              <span>
                {skill.name}
                {offensive && !skillInRange ? ' · far' : ''}
              </span>
              <span className="opacity-60">
                {cooldown > 0 ? `${cooldown}t` : silencedBlock ? 'Sil.' : `${skill.mpCost} MP`}
              </span>
            </button>
          );
        })}

        {usableConsumables.length > 0 && (
          <button
            type="button"
            onClick={() => setItemsOpen((open) => !open)}
            className={cn(
              'pressable inline-flex h-11 shrink-0 items-center gap-1.5 rounded-xl border px-3 text-[10px] font-bold',
              itemsOpen
                ? 'border-emerald-300/50 bg-emerald-500/25 text-emerald-100'
                : 'border-emerald-300/20 bg-emerald-300/[0.07] text-emerald-200',
            )}
          >
            <FlaskConical size={13} />
            Items · {usableConsumables.reduce((acc, x) => acc + x.entry.qty, 0)}
          </button>
        )}

        <button
          type="button"
          onClick={() => dispatch({ type: 'COMBAT_GUARD' })}
          className="pressable inline-flex h-11 shrink-0 items-center gap-1.5 rounded-xl border border-blue-300/20 bg-blue-300/[0.07] px-3 text-[10px] font-bold text-blue-200"
        >
          <Shield size={13} />
          Guard
        </button>

        {playerBand !== 'Melee' && (
          <button
            type="button"
            disabled={movedThisTurn}
            onClick={() => dispatch({ type: 'COMBAT_MOVE', direction: 'advance' })}
            className="pressable inline-flex h-11 shrink-0 items-center gap-1 rounded-xl border border-white/10 bg-white/[0.045] px-3 text-[10px] font-bold text-slate-300 disabled:opacity-35"
          >
            <ArrowUp size={13} />
            {movedThisTurn ? 'Moved' : 'Advance'}
          </button>
        )}
        {playerBand !== 'Far' && (
          <button
            type="button"
            disabled={movedThisTurn}
            onClick={() => dispatch({ type: 'COMBAT_MOVE', direction: 'retreat' })}
            className="pressable inline-flex h-11 shrink-0 items-center gap-1 rounded-xl border border-white/10 bg-white/[0.045] px-3 text-[10px] font-bold text-slate-300 disabled:opacity-35"
          >
            <ArrowDown size={13} />
            {movedThisTurn ? 'Moved' : 'Retreat'}
          </button>
        )}

        {canOfferYield && (
          <button
            type="button"
            onClick={onYield}
            className="pressable inline-flex h-11 shrink-0 items-center gap-1.5 rounded-xl border border-amber-400/30 bg-amber-500/10 px-3 text-[10px] font-bold text-amber-200"
          >
            <Flag size={13} />
            Yield
          </button>
        )}

        <button
          type="button"
          onClick={() => dispatch({ type: 'COMBAT_FLEE' })}
          className="pressable inline-flex h-11 shrink-0 items-center gap-1.5 rounded-xl border border-white/[0.08] px-3 text-[10px] font-bold text-slate-400"
        >
          <Footprints size={13} />
          Flee
        </button>
      </div>
    </div>
  );
}
