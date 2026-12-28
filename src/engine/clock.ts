import { Entity, GameStateSnapshot, WorldClock, WorldPack } from '../types/game';
import { Ruleset } from '../types/ruleset';
import { evaluateExpression } from './expression';
import { getStatusDef, recalculateEntityDerived } from './stats';
import { expireOverdueContracts, refreshBountyBoard } from './quests';

export function formatClockTime(clock: WorldClock): string {
  const hh = String(clock.hour).padStart(2, '0');
  const mm = String(clock.minute).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function formatClockShort(clock: WorldClock): string {
  return `D${clock.day} ${formatClockTime(clock)}`;
}

export function createInitialClock(start: { day: number; hour: number; minute: number }): WorldClock {
  return {
    day: start.day,
    hour: start.hour,
    minute: start.minute,
    totalMinutes: (start.day - 1) * 1440 + start.hour * 60 + start.minute,
    totalRounds: 0,
    lastRefreshDay: start.day,
  };
}

/**
 * Checks whether the clock crossed a daily 06:00 board/shop reset boundary.
 */
function computeEffectiveRefreshDay(totalMinutes: number): number {
  // Shift by -6h (360 min) so 06:00 starts a new "guild day".
  return Math.floor((totalMinutes - 360) / 1440) + 1;
}

export function restockShops(
  pack: WorldPack,
  existingShopStock?: GameStateSnapshot['shopStock'],
): GameStateSnapshot['shopStock'] {
  const out: GameStateSnapshot['shopStock'] = {};
  if (existingShopStock) {
    for (const [nodeId, entries] of Object.entries(existingShopStock)) {
      out[nodeId] = entries.map((e) => ({ ...e, currentQty: e.baseQty }));
    }
  }
  for (const [nodeId, entries] of Object.entries(pack.shops)) {
    out[nodeId] = entries.map((e) => ({ ...e, currentQty: e.baseQty }));
  }
  return out;
}

export function advanceClockMinutes(
  state: GameStateSnapshot,
  minutes: number,
  ruleset: Ruleset,
  pack: WorldPack,
): { state: GameStateSnapshot; messages: string[] } {
  const safeMinutes = Math.max(0, Math.floor(minutes));
  if (safeMinutes === 0) return { state, messages: [] };

  const prevRefreshDay = computeEffectiveRefreshDay(state.clock.totalMinutes);
  const newTotal = state.clock.totalMinutes + safeMinutes;
  const newDay = Math.floor(newTotal / 1440) + 1;
  const minuteOfDay = newTotal % 1440;
  const newHour = Math.floor(minuteOfDay / 60);
  const newMinute = minuteOfDay % 60;
  const newRefreshDay = computeEffectiveRefreshDay(newTotal);

  const messages: string[] = [];
  let nextClock: WorldClock = {
    ...state.clock,
    day: newDay,
    hour: newHour,
    minute: newMinute,
    totalMinutes: newTotal,
  };

  // Tick cooldowns & statuses out of combat respecting tickType and DOT/HOT formulas
  const entities: Record<string, Entity> = { ...state.entities };
  if (!state.combat?.active) {
    const roundEquiv = safeMinutes >= 10 ? Math.max(1, Math.floor(safeMinutes / 10)) : 0;
    const trackedIds = Array.from(new Set([...state.partyIds, ...(state.benchedCompanionIds ?? [])]));
    for (const id of trackedIds) {
      const ent = entities[id];
      if (!ent) continue;
      const nextCooldowns: Record<string, number> = {};
      for (const [skillId, cd] of Object.entries(ent.cooldowns)) {
        const rem = cd - roundEquiv;
        if (rem > 0) nextCooldowns[skillId] = rem;
      }

      let hp = ent.pools.hp;
      let fellDown = false;
      const maxHp = ent.derived.max_hp ?? hp;
      const nextStatuses = [];
      for (const st of ent.statuses) {
        const def = getStatusDef(ruleset, st.key);
        if (st.key === 'downed' || def?.kind === 'downed') {
          nextStatuses.push(st);
          continue;
        }
        const effectiveTickType = def?.tickType ?? st.tickType ?? 'round';
        const ticks = effectiveTickType === 'minute' ? safeMinutes : roundEquiv;
        if (ticks <= 0) {
          nextStatuses.push(st);
          continue;
        }
        const appliedTicks = Math.min(Math.max(0, st.remaining), ticks);
        if (!ent.dead && !ent.downed && appliedTicks > 0) {
          if (def?.damagePerTickFormula) {
            const perTick = Math.max(
              1,
              Math.floor(evaluateExpression(def.damagePerTickFormula, { level: ent.level, max_hp: maxHp })),
            );
            const totalDmg = perTick * appliedTicks;
            hp = Math.max(0, hp - totalDmg);
            messages.push(`${ent.name} takes ${totalDmg} ${def.label} damage.`);
          }
          if (def?.healPerTickFormula) {
            const perTick = Math.max(
              1,
              Math.floor(evaluateExpression(def.healPerTickFormula, { level: ent.level, max_hp: maxHp })),
            );
            const totalHeal = Math.min(perTick * appliedTicks, Math.max(0, maxHp - hp));
            hp += totalHeal;
            if (totalHeal > 0) {
              messages.push(`${ent.name} recovers +${totalHeal} HP (${def.label}).`);
            }
          }
        }
        const rem = st.remaining - ticks;
        if (rem > 0) {
          nextStatuses.push({ ...st, remaining: rem });
        }
      }

      let updated: Entity = {
        ...ent,
        cooldowns: nextCooldowns,
        statuses: nextStatuses,
        pools: { ...ent.pools, hp },
      };
      if (hp <= 0 && !ent.dead && !ent.downed) {
        fellDown = true;
        updated.downed = true;
        updated.statuses = [
          ...updated.statuses,
          { key: 'downed', label: 'Downed', remaining: 99, tickType: 'round' },
        ];
        messages.push(`${ent.name} collapses (Downed)!`);
      }
      entities[id] = recalculateEntityDerived(updated, ruleset, pack);
      if (fellDown) {
        entities[id].pools.hp = 0;
      }
    }
  }

  let nextShopStock = state.shopStock;
  let nextBounties = state.bounties;
  let nextIdCounter = state.nextIdCounter;

  if (newRefreshDay > prevRefreshDay) {
    nextClock = { ...nextClock, lastRefreshDay: newDay };
    nextShopStock = restockShops(pack, state.shopStock);
    const expiredRes = expireOverdueContracts(state.bounties, newDay);
    for (const title of expiredRes.expired) {
      messages.push(`Contract expired: ${title}.`);
    }
    const refreshed = refreshBountyBoard(expiredRes.bounties, pack, newDay, nextIdCounter);
    nextBounties = refreshed.bounties;
    nextIdCounter = refreshed.nextIdCounter;
    messages.push('Dawn reset (06:00): Bounty board and shop stock refreshed.');
  }

  return {
    state: {
      ...state,
      clock: nextClock,
      entities,
      shopStock: nextShopStock,
      bounties: nextBounties,
      nextIdCounter,
    },
    messages,
  };
}

/**
 * Processes start-of-turn ticks for one combatant: DOTs, HOTs, cooldown reduction, status duration.
 */
export function tickCombatantStartOfTurn(
  entity: Entity,
  ruleset: Ruleset,
  pack: WorldPack,
): {
  entity: Entity;
  logs: string[];
  skippedByControl: boolean;
  fellDown: boolean;
} {
  const logs: string[] = [];
  let hp = entity.pools.hp;
  let skippedByControl = false;
  let fellDown = false;

  // Reduce skill cooldowns
  const nextCooldowns: Record<string, number> = {};
  for (const [skillId, cd] of Object.entries(entity.cooldowns)) {
    const rem = cd - 1;
    if (rem > 0) nextCooldowns[skillId] = rem;
  }

  const nextStatuses = [];
  for (const st of entity.statuses) {
    const def = getStatusDef(ruleset, st.key);
    if (def?.skipsTurn && st.key !== 'downed') {
      skippedByControl = true;
      logs.push(`${entity.name} is ${def.label} and loses the turn!`);
    }

    if (!entity.dead && !entity.downed) {
      if (def?.damagePerTickFormula) {
        const dmg = Math.max(
          1,
          Math.floor(evaluateExpression(def.damagePerTickFormula, { level: entity.level, max_hp: entity.derived.max_hp ?? 50 })),
        );
        hp = Math.max(0, hp - dmg);
        logs.push(`${entity.name} takes ${dmg} ${def.label} damage.`);
      }
      if (def?.healPerTickFormula) {
        const heal = Math.max(
          1,
          Math.floor(evaluateExpression(def.healPerTickFormula, { level: entity.level, max_hp: entity.derived.max_hp ?? 50 })),
        );
        const maxHp = entity.derived.max_hp ?? 50;
        const actual = Math.min(heal, maxHp - hp);
        hp += actual;
        if (actual > 0) {
          logs.push(`${entity.name} recovers +${actual} HP (${def.label}).`);
        }
      }
    }

    const tickType = def?.tickType ?? st.tickType ?? 'round';
    if (st.key === 'downed' || def?.kind === 'downed' || tickType === 'minute') {
      nextStatuses.push(st);
    } else if (st.remaining - 1 > 0) {
      nextStatuses.push({ ...st, remaining: st.remaining - 1 });
    } else {
      logs.push(`${entity.name}'s ${st.label} faded.`);
    }
  }

  let mp = entity.pools.mp;
  if (!entity.dead && !entity.downed) {
    const maxMp = Math.max(0, entity.derived.max_mp ?? 0);
    if (maxMp > 0) {
      let mpRegenBonus = 0;
      if (entity.skillTree) {
        for (const path of entity.skillTree.paths) {
          for (const node of path.nodes) {
            if (node.unlocked && node.kind === 'passive' && node.passiveEffect?.mpRegenBonus) {
              mpRegenBonus += node.passiveEffect.mpRegenBonus;
            }
          }
        }
      }
      const baseRegen = Math.max(1, Math.floor(maxMp * 0.03)) + mpRegenBonus;
      mp = Math.min(maxMp, mp + baseRegen);
    }
  }

  let updated: Entity = {
    ...entity,
    cooldowns: nextCooldowns,
    statuses: nextStatuses,
    pools: { ...entity.pools, hp, mp },
  };

  if (hp <= 0 && !entity.dead && !entity.downed) {
    fellDown = true;
    if (entity.isEnemy) {
      updated.dead = true;
      logs.push(`${entity.name} collapses from ${entity.statuses.map((s) => s.label).join('/') || 'wounds'}!`);
    } else {
      updated.downed = true;
      updated.statuses = [
        ...updated.statuses,
        { key: 'downed', label: 'Downed', remaining: 99, tickType: 'round' },
      ];
      logs.push(`${entity.name} collapses (Downed)!`);
    }
  }

  updated = recalculateEntityDerived(updated, ruleset, pack);

  return { entity: updated, logs, skippedByControl, fellDown };
}
