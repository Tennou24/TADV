import { Entity, GameStateSnapshot } from '../types/game';
import { TimeSlot } from '../types/lifeSim';
import { isWeekendDay, SLOT_META, TIME_SLOTS } from './lifeClock';

export function getNpcLocationForSlot(
  entity: Entity,
  day: number,
  slot: TimeSlot,
): string | null {
  if (entity.isPlayer || entity.relationship?.archived) return null;
  const schedule = entity.lifeProfile?.staticSchedule;
  if (schedule) {
    const table = isWeekendDay(day) ? schedule.weekend : schedule.weekday;
    const mapped = table[slot];
    if (mapped) return mapped;
  }
  return entity.lifeProfile?.homeNodeId ?? entity.locationNodeId ?? null;
}

export function getNpcsAtVenue(
  state: Pick<GameStateSnapshot, 'entities' | 'lifeSim'>,
  nodeId: string,
): Entity[] {
  const life = state.lifeSim;
  if (!life) return [];
  return Object.values(state.entities).filter(
    (entity) => !entity.isPlayer && getNpcLocationForSlot(entity, life.day, life.slot) === nodeId,
  );
}

export function hasSynergy(entity: Entity): boolean {
  const rel = entity.relationship;
  if (!rel || rel.archived || !rel.met) return false;
  return rel.tier >= 2;
}

/** Returns Tier 2+ met NPCs co-located at a venue for the current day/slot. */
export function getSynergyNpcsAtVenue(
  state: Pick<GameStateSnapshot, 'entities' | 'lifeSim'>,
  nodeId: string,
): Entity[] {
  return getNpcsAtVenue(state, nodeId).filter(hasSynergy);
}

export function getNpcScheduleRows(entity: Entity): {
  slot: TimeSlot;
  label: string;
  timeText: string;
  weekdayNodeId: string | null;
  weekendNodeId: string | null;
}[] {
  const schedule = entity.lifeProfile?.staticSchedule;
  const fallback = entity.lifeProfile?.homeNodeId ?? entity.locationNodeId ?? null;
  return TIME_SLOTS.map((slot) => ({
    slot,
    label: SLOT_META[slot].label,
    timeText: SLOT_META[slot].timeText,
    weekdayNodeId: schedule?.weekday[slot] ?? fallback,
    weekendNodeId: schedule?.weekend[slot] ?? fallback,
  }));
}

export function syncEntityLocationsForSlot(state: GameStateSnapshot): GameStateSnapshot {
  const life = state.lifeSim;
  if (!life) return state;
  let changed = false;
  const nextEntities: Record<string, Entity> = { ...state.entities };
  for (const [id, ent] of Object.entries(state.entities)) {
    if (ent.isPlayer || ent.relationship?.archived) continue;
    const targetNode = getNpcLocationForSlot(ent, life.day, life.slot);
    if (targetNode && ent.locationNodeId !== targetNode) {
      nextEntities[id] = { ...ent, locationNodeId: targetNode };
      changed = true;
    }
  }
  return changed ? { ...state, entities: nextEntities } : state;
}
