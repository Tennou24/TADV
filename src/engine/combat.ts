import {
  ActiveStatus,
  AdvantageMode,
  BattleOutcomeReport,
  CombatAnimEvent,
  CombatStageSnapshot,
  CombatState,
  CombatVisualElement,
  CombatantSlot,
  DynamicEnemySpec,
  EncounterStakes,
  Entity,
  FeedEntry,
  GameStateSnapshot,
  PendingRollRequest,
  PortraitRef,
  RangeBandOrder,
  RollModifierOption,
  SkillDef,
  WorldPack,
} from '../types/game';
import { Ruleset } from '../types/ruleset';
import { formatClockTime, tickCombatantStartOfTurn } from './clock';
import { formatD20Formula, rollDice } from './dice';
import { buildDynamicEnemies, synthesizeUnknownMobSpec } from './dynamicEnemies';
import { evaluateEnemyTurn, shouldTriggerPhaseShift } from './enemyAi';
import { evaluateCompanionGambit } from './gambits';
import { addItemToInventory, removeItemFromInventory, rollLootTable } from './inventory';
import { autoInvestSkillPoints, collectEntityPassives, getTreeSkillDef } from './skillTree';
import { applyQuestEventHook } from './quests';
import { nextRandom, weightedPick } from './rng';
import {
  getDamageTakenMultiplier,
  getItemDef,
  getStatusDef,
  grantXp,
  recalculateEntityDerived,
} from './stats';
import { findWorldNode } from './worldNodes';

let _animCollector: CombatAnimEvent[] | null = null;
let _animCounter = 1;

export function beginAnimEventCapture(): void {
  _animCollector = [];
}

export function endAnimEventCapture(): CombatAnimEvent[] {
  const out = _animCollector ?? [];
  _animCollector = null;
  return out;
}

export function captureStageSnapshot(
  state: GameStateSnapshot,
  fallbackCombat?: CombatState,
): CombatStageSnapshot {
  const combat = state.combat ?? fallbackCombat;
  const partyHp: Record<string, number> = {};
  const partyMp: Record<string, number> = {};
  const partyDowned: Record<string, boolean> = {};
  const partyDead: Record<string, boolean> = {};
  const partyStatuses: Record<string, ActiveStatus[]> = {};

  for (const id of state.partyIds) {
    const ent = state.entities[id];
    if (!ent) continue;
    partyHp[id] = ent.pools.hp;
    partyMp[id] = ent.pools.mp;
    partyDowned[id] = ent.downed;
    partyDead[id] = ent.dead;
    partyStatuses[id] = ent.statuses.map((s) => ({ ...s }));
  }

  const enemyHp: Record<string, number> = {};
  const enemyDead: Record<string, boolean> = {};
  const enemyStatuses: Record<string, ActiveStatus[]> = {};
  const bands: Record<string, 'Melee' | 'Close' | 'Far'> = {};
  const threat: Record<string, Record<string, number>> = {};

  if (combat) {
    for (const enemy of Object.values(combat.enemies)) {
      enemyHp[enemy.id] = enemy.pools.hp;
      enemyDead[enemy.id] = enemy.dead;
      enemyStatuses[enemy.id] = enemy.statuses.map((s) => ({ ...s }));
      if (combat.threat[enemy.id]) {
        threat[enemy.id] = { ...combat.threat[enemy.id] };
      }
    }
    for (const slot of combat.turnOrder) {
      bands[slot.entityId] = slot.band;
    }
  }

  return {
    round: combat?.round ?? 1,
    partyHp,
    partyMp,
    partyDowned,
    partyDead,
    partyStatuses,
    enemyHp,
    enemyDead,
    enemyStatuses,
    bands,
    threat,
  };
}

function emitCombatEvent(
  event: Omit<CombatAnimEvent, 'id' | 'snapshot'>,
  state: GameStateSnapshot,
  fallbackCombat?: CombatState,
): void {
  if (!_animCollector) return;
  _animCollector.push({
    ...event,
    id: `ev_${_animCounter++}`,
    snapshot: captureStageSnapshot(state, fallbackCombat),
  });
}

function inferSkillElement(skill: SkillDef): CombatVisualElement {
  if (skill.element) return skill.element;
  const lower = `${skill.id} ${skill.name}`.toLowerCase();
  if (lower.includes('fire') || lower.includes('ember') || lower.includes('cinder') || lower.includes('flame') || skill.applyStatus?.key === 'burning') return 'fire';
  if (lower.includes('ice') || lower.includes('frost') || lower.includes('chill') || lower.includes('cryo')) return 'ice';
  if (lower.includes('lightning') || lower.includes('thunder') || lower.includes('shock') || lower.includes('arc')) return 'lightning';
  if (lower.includes('cyber') || lower.includes('emp') || lower.includes('neural') || lower.includes('plasma')) return 'cyber';
  if (lower.includes('void') || lower.includes('shadow') || lower.includes('hex') || skill.applyStatus?.key === 'silenced') return 'void';
  if (lower.includes('bleed') || lower.includes('rend') || skill.applyStatus?.key === 'bleeding') return 'bleed';
  if (lower.includes('radiant') || lower.includes('bless')) return 'radiant';
  if (lower.includes('acid') || skill.applyStatus?.key === 'poisoned') return 'acid';
  if (skill.tag === 'taunt' || lower.includes('shield') || skill.applyStatus?.key === 'shielded') return 'shield';
  if (skill.tag === 'heal') return 'heal';
  if (skill.tag === 'buff') return 'buff';
  if (skill.tag === 'debuff' || skill.applyStatus?.key === 'marked') return 'debuff';
  return 'physical';
}

export function isEntitySilenced(entity: Entity, ruleset: Ruleset): boolean {
  return entity.statuses.some((st) => Boolean(getStatusDef(ruleset, st.key)?.blocksSkills));
}

export type LogFn = (
  state: GameStateSnapshot,
  kind: FeedEntry['kind'],
  text: string,
  extra?: Partial<Pick<FeedEntry, 'pills' | 'speaker' | 'targetLabel' | 'usagePill' | 'inspectorId'>>,
) => GameStateSnapshot;

export function getEffectiveRange(
  a: 'Melee' | 'Close' | 'Far',
  b: 'Melee' | 'Close' | 'Far',
): 'Melee' | 'Close' | 'Far' {
  const rank = Math.max(RangeBandOrder[a], RangeBandOrder[b]);
  return rank === 0 ? 'Melee' : rank === 1 ? 'Close' : 'Far';
}

export function canReachBand(
  range: 'Melee' | 'Close' | 'Far' | 'Self' | 'AnyAlly',
  actorBand: 'Melee' | 'Close' | 'Far',
  targetBand: 'Melee' | 'Close' | 'Far',
): boolean {
  if (range === 'Self' || range === 'AnyAlly' || range === 'Far') return true;
  return RangeBandOrder[getEffectiveRange(actorBand, targetBand)] <= RangeBandOrder[range];
}

export function getWeaponRange(actor: Entity, pack: WorldPack): 'Melee' | 'Close' | 'Far' {
  const weapon = getItemDef(pack, actor.equipment.weapon);
  return weapon?.weaponRange ?? 'Melee';
}

export function getWeaponDice(actor: Entity, pack: WorldPack): string {
  const weapon = getItemDef(pack, actor.equipment.weapon);
  return weapon?.weaponDice ?? '1d4';
}

export function getSkillDef(
  pack: WorldPack,
  skillId: string,
  combat?: CombatState | null,
  entity?: Entity,
): SkillDef | undefined {
  if (combat?.battleSkills?.[skillId]) return combat.battleSkills[skillId];
  const treeSkill = getTreeSkillDef(entity, skillId);
  if (treeSkill) return treeSkill;
  return pack.skills.find((s) => s.id === skillId);
}

export function getCombatant(state: GameStateSnapshot, entityId: string): Entity | undefined {
  if (state.entities[entityId]) return state.entities[entityId];
  return state.combat?.enemies[entityId];
}

export function setCombatant(state: GameStateSnapshot, entity: Entity): GameStateSnapshot {
  if (entity.isEnemy && state.combat) {
    return {
      ...state,
      combat: {
        ...state.combat,
        enemies: { ...state.combat.enemies, [entity.id]: entity },
      },
    };
  }
  return {
    ...state,
    entities: { ...state.entities, [entity.id]: entity },
  };
}

function getSlot(combat: CombatState, entityId: string): CombatantSlot | undefined {
  return combat.turnOrder.find((s) => s.entityId === entityId);
}

export function getCurrentTurnEntityId(state: GameStateSnapshot): string | null {
  if (!state.combat?.active) return null;
  return state.combat.turnOrder[state.combat.activeIndex]?.entityId ?? null;
}

export function isPlayerTurn(state: GameStateSnapshot): boolean {
  const activeId = getCurrentTurnEntityId(state);
  if (!activeId) return false;
  const ent = getCombatant(state, activeId);
  return Boolean(ent?.isPlayer);
}

export function appendFeed(
  state: GameStateSnapshot,
  kind: FeedEntry['kind'],
  text: string,
  extra?: Partial<Pick<FeedEntry, 'pills' | 'speaker' | 'targetLabel' | 'usagePill' | 'inspectorId'>>,
): GameStateSnapshot {
  const id = `f_${state.nextIdCounter}`;
  const entry: FeedEntry = {
    id,
    timestampDay: state.clock.day,
    timestampTime: formatClockTime(state.clock),
    kind,
    text,
    ...extra,
  };
  const nextFeed = [...state.feed, entry];
  // Keep feed memory bounded in chunks (never sliding-window-by-1) so prompt cache prefixes stay intact.
  const trimmed = nextFeed.length > 400 ? nextFeed.slice(100) : nextFeed;
  return {
    ...state,
    feed: trimmed,
    nextIdCounter: state.nextIdCounter + 1,
  };
}

export function addThreat(
  combat: CombatState,
  enemyId: string,
  allyId: string,
  amount: number,
): CombatState {
  if (amount === 0) return combat;
  const prevRow = combat.threat[enemyId] ?? {};
  const nextVal = Math.max(0, Math.round((prevRow[allyId] ?? 0) + amount));
  return {
    ...combat,
    threat: {
      ...combat.threat,
      [enemyId]: { ...prevRow, [allyId]: nextVal },
    },
  };
}

export function addThreatToAllEnemies(
  combat: CombatState,
  allyId: string,
  amount: number,
): CombatState {
  let next = combat;
  for (const enemy of Object.values(combat.enemies)) {
    if (!enemy.dead) {
      next = addThreat(next, enemy.id, allyId, amount);
    }
  }
  return next;
}

export function getHighestThreatTarget(
  state: GameStateSnapshot,
  enemy: Entity,
  ruleset?: Ruleset,
): Entity | undefined {
  if (!state.combat) return undefined;
  const livingAllies = state.partyIds
    .map((id) => state.entities[id])
    .filter((e): e is Entity => Boolean(e && !e.dead && !e.downed));

  if (livingAllies.length === 0) return undefined;

  // Control status with forcesTargetSource forces focus on the source if alive & not downed
  const taunt = enemy.statuses.find((s) => {
    if (!s.sourceId) return false;
    if (ruleset) return Boolean(getStatusDef(ruleset, s.key)?.forcesTargetSource);
    return s.key === 'taunted';
  });
  if (taunt?.sourceId) {
    const taunter = livingAllies.find((a) => a.id === taunt.sourceId);
    if (taunter) return taunter;
  }

  const row = state.combat.threat[enemy.id] ?? {};
  livingAllies.sort((a, b) => {
    const ta = row[a.id] ?? 0;
    const tb = row[b.id] ?? 0;
    if (tb !== ta) return tb - ta;
    return a.id.localeCompare(b.id);
  });
  return livingAllies[0];
}

export function applyStatusEffect(
  target: Entity,
  statusKey: string,
  duration: number,
  sourceId: string | undefined,
  ruleset: Ruleset,
  pack: WorldPack,
): { entity: Entity; label: string } {
  const def = getStatusDef(ruleset, statusKey);
  if (!def) return { entity: target, label: statusKey };
  const remaining = Math.max(1, duration);
  const filtered = target.statuses.filter((s) => s.key !== statusKey);
  const nextStatus: ActiveStatus = {
    key: statusKey,
    label: def.label,
    remaining,
    tickType: def.tickType,
    sourceId,
  };
  const updated = recalculateEntityDerived(
    { ...target, statuses: [...filtered, nextStatus] },
    ruleset,
    pack,
  );
  return { entity: updated, label: def.label };
}

function createEnemyInstance(
  templateId: string,
  instanceIndex: number,
  ruleset: Ruleset,
  pack: WorldPack,
  portraitOverrides?: Record<string, PortraitRef>,
): Entity | null {
  const tpl = pack.mobs.find((m) => m.id === templateId);
  if (!tpl) return null;
  const suffix = instanceIndex > 0 ? ` ${instanceIndex + 1}` : '';
  const override = portraitOverrides?.[templateId];
  const entity: Entity = {
    ...tpl,
    id: `${templateId}#${instanceIndex + 1}`,
    name: `${tpl.name}${suffix}`,
    portraitId: override?.portraitId ?? tpl.portraitId,
    portraitFit: override?.fit ?? tpl.portraitFit,
    baseAttributes: { ...tpl.baseAttributes },
    equipment: { ...tpl.equipment },
    skillIds: [...tpl.skillIds],
    gambits: [...tpl.gambits],
    derived: {},
    pools: { hp: 1, mp: 0 },
    cooldowns: {},
    statuses: [],
    downed: false,
    dead: false,
    deathSaves: { successes: 0, failures: 0 },
  };
  return recalculateEntityDerived(entity, ruleset, pack, { fillPools: true });
}

function buildBattleOutcomeReport(params: {
  outcome: BattleOutcomeReport['outcome'];
  combat: CombatState;
  state: GameStateSnapshot;
  pack: WorldPack;
  xpGained: number;
  goldGained: number;
  lootNames: string[];
  summary: string;
}): BattleOutcomeReport {
  const node = findWorldNode(params.pack, params.state, params.combat.nodeId);
  const enemies = Object.values(params.combat.enemies);
  const downedAllies = params.state.partyIds
    .map((id) => params.state.entities[id])
    .filter((e): e is Entity => Boolean(e && e.downed && !e.dead))
    .map((e) => e.name);
  const fallenAllies = params.state.partyIds
    .map((id) => params.state.entities[id])
    .filter((e): e is Entity => Boolean(e && e.dead))
    .map((e) => e.name);
  return {
    outcome: params.outcome,
    encounterLabel: params.combat.encounterLabel,
    nodeName: node?.name ?? params.combat.nodeId,
    rounds: params.combat.round,
    enemiesFaced: enemies.map((e) => e.name),
    defeatedEnemies: enemies.filter((e) => e.dead).map((e) => e.name),
    xpGained: params.xpGained,
    goldGained: params.goldGained,
    lootNames: params.lootNames,
    downedAllies,
    fallenAllies,
    stakes: params.combat.stakes ?? 'lethal',
    summary: params.summary,
  };
}

export function startEncounter(
  state: GameStateSnapshot,
  ruleset: Ruleset,
  pack: WorldPack,
  forcedMobIds?: string[],
  options?: {
    encounterLabel?: string;
    stakes?: EncounterStakes;
    enemies?: DynamicEnemySpec[];
  },
): GameStateSnapshot {
  const node = findWorldNode(pack, state, state.currentNodeId);
  if (!node) return appendFeed(state, 'warning', 'Cannot find current zone.');

  let mobIds: string[] = [];
  let dynamicSpecs: DynamicEnemySpec[] = [...(options?.enemies ?? [])];
  let encounterLabel = options?.encounterLabel?.trim() || 'Encounter';
  const stakes: EncounterStakes = options?.stakes ?? 'lethal';
  let seed = state.rngSeed;

  if (dynamicSpecs.length > 0 || (forcedMobIds && forcedMobIds.length > 0)) {
    mobIds = forcedMobIds ?? [];
    if (!options?.encounterLabel?.trim()) {
      encounterLabel = stakes === 'non_lethal' ? 'Duel' : dynamicSpecs[0]?.name ? `${dynamicSpecs[0].name} Encounter` : 'Skirmish';
    }
  } else {
    if (node.encounterTable.length === 0) {
      return appendFeed(state, 'system', 'This area is safe — no monsters roam here.');
    }
    const picked = weightedPick(seed, node.encounterTable);
    if (!picked) return state;
    seed = picked.seed;
    mobIds = picked.item.mobIds;
    encounterLabel = options?.encounterLabel?.trim() || picked.item.label;
  }

  const counts: Record<string, number> = {};
  const enemies: Record<string, Entity> = {};
  const unknownSpecs: DynamicEnemySpec[] = [];

  for (const mobId of mobIds) {
    const idx = counts[mobId] ?? 0;
    counts[mobId] = idx + 1;
    const enemy = createEnemyInstance(mobId, idx, ruleset, pack, state.portraitOverrides);
    if (enemy) {
      enemies[enemy.id] = enemy;
    } else {
      unknownSpecs.push(synthesizeUnknownMobSpec(mobId));
    }
  }

  let battleSkills: Record<string, SkillDef> = {};
  const allDynamicSpecs = [...dynamicSpecs, ...unknownSpecs];
  if (allDynamicSpecs.length > 0) {
    const built = buildDynamicEnemies(allDynamicSpecs, state, ruleset, pack, enemies);
    Object.assign(enemies, built.enemies);
    battleSkills = built.battleSkills;
  }

  // Never start an empty encounter when the caller asked for one
  if (Object.keys(enemies).length === 0) {
    const fallback = buildDynamicEnemies(
      [{ name: encounterLabel !== 'Encounter' ? encounterLabel : 'Challenger', archetype: 'bruiser', threat: 'standard' }],
      state,
      ruleset,
      pack,
    );
    Object.assign(enemies, fallback.enemies);
    Object.assign(battleSkills, fallback.battleSkills);
  }

  const turnOrder: CombatantSlot[] = [];
  const initEntries: { slot: CombatantSlot; dex: number }[] = [];

  for (const allyId of state.partyIds) {
    const ally = state.entities[allyId];
    if (!ally || ally.dead) continue;
    const roll = rollDice(seed, formatD20Formula(ally.derived.init_mod ?? 0));
    seed = roll.seed;
    initEntries.push({
      slot: {
        entityId: ally.id,
        initiative: roll.result.total,
        band: ally.defaultBand,
        team: 'party',
        actedThisRound: false,
        movedThisTurn: false,
      },
      dex: ally.baseAttributes.dex ?? 10,
    });
  }

  for (const enemy of Object.values(enemies)) {
    const roll = rollDice(seed, formatD20Formula(enemy.derived.init_mod ?? 0));
    seed = roll.seed;
    initEntries.push({
      slot: {
        entityId: enemy.id,
        initiative: roll.result.total,
        band: enemy.defaultBand,
        team: 'enemy',
        actedThisRound: false,
        movedThisTurn: false,
      },
      dex: enemy.baseAttributes.dex ?? 10,
    });
  }

  initEntries.sort((a, b) => {
    if (b.slot.initiative !== a.slot.initiative) return b.slot.initiative - a.slot.initiative;
    if (b.dex !== a.dex) return b.dex - a.dex;
    return a.slot.entityId.localeCompare(b.slot.entityId);
  });

  for (const e of initEntries) turnOrder.push(e.slot);

  // Seed starting threat so Tank has slight opening aggro
  const threat: Record<string, Record<string, number>> = {};
  for (const enemy of Object.values(enemies)) {
    const row: Record<string, number> = {};
    for (const allyId of state.partyIds) {
      const ally = state.entities[allyId];
      if (!ally) continue;
      row[allyId] = ally.role === 'Tank' ? 10 : ally.role === 'DPS' ? 5 : 2;
    }
    threat[enemy.id] = row;
  }

  // Apply skill-tree start-of-combat passive statuses (e.g., Shielded 2t)
  const entitiesWithStartPassives = { ...state.entities };
  for (const allyId of state.partyIds) {
    let ally = entitiesWithStartPassives[allyId];
    if (!ally || ally.dead) continue;
    const passives = collectEntityPassives(ally);
    for (const st of passives.startCombatStatuses) {
      ally = applyStatusEffect(ally, st.key, st.duration, ally.id, ruleset, pack).entity;
    }
    entitiesWithStartPassives[allyId] = ally;
  }

  let next: GameStateSnapshot = {
    ...state,
    entities: entitiesWithStartPassives,
    rngSeed: seed,
    lastBattleReport: null,
    combat: {
      active: true,
      round: 1,
      nodeId: node.id,
      encounterLabel,
      stakes,
      turnOrder,
      activeIndex: 0,
      enemies,
      battleSkills,
      enemyTelegraphs: {},
      enemyPhaseShifted: {},
      threat,
      lastOutcome: 'ongoing',
    },
    pendingRoll: null,
  };

  next = appendFeed(
    next,
    'combat',
    `Combat started in ${node.name}: ${encounterLabel} (${Object.values(enemies)
      .map((e) => e.name)
      .join(', ')})!`,
    { pills: ['Round 1', encounterLabel, ...(stakes === 'non_lethal' ? ['Non-Lethal'] : [])] },
  );

  emitCombatEvent(
    {
      type: 'encounter_start',
      actorId: '',
      actorName: node.name,
      actorTeam: 'enemy',
      targetIds: Object.keys(enemies),
      label: encounterLabel,
      element: 'physical',
      summary: `${encounterLabel} appeared!`,
    },
    next,
  );

  // Kick off turns until a player needs to act
  return processCurrentAndSubsequentTurns(next, ruleset, pack, true);
}

export function addEnemiesToEncounter(
  state: GameStateSnapshot,
  specs: DynamicEnemySpec[],
  ruleset: Ruleset,
  pack: WorldPack,
  reason?: string,
): GameStateSnapshot {
  if (!state.combat?.active || specs.length === 0) return state;
  const built = buildDynamicEnemies(specs, state, ruleset, pack, state.combat.enemies);
  const newEnemies = Object.values(built.enemies);
  if (newEnemies.length === 0) return state;

  let seed = state.rngSeed;
  const nextTurnOrder = [...state.combat.turnOrder];
  const nextThreat = { ...state.combat.threat };
  const nextEnemies = { ...state.combat.enemies, ...built.enemies };

  for (const enemy of newEnemies) {
    const roll = rollDice(seed, formatD20Formula(enemy.derived.init_mod ?? 0));
    seed = roll.seed;
    nextTurnOrder.push({
      entityId: enemy.id,
      initiative: roll.result.total,
      band: enemy.defaultBand,
      team: 'enemy',
      actedThisRound: false,
      movedThisTurn: false,
    });
    const row: Record<string, number> = {};
    for (const allyId of state.partyIds) {
      const ally = state.entities[allyId];
      if (!ally) continue;
      row[allyId] = ally.role === 'Tank' ? 10 : ally.role === 'DPS' ? 5 : 2;
    }
    nextThreat[enemy.id] = row;
  }

  const currentTurnOwnerId = state.combat.turnOrder[state.combat.activeIndex]?.entityId ?? null;
  const getEntityDex = (entityId: string): number => {
    const ent = nextEnemies[entityId] ?? state.entities[entityId];
    return ent?.baseAttributes.dex ?? 10;
  };
  nextTurnOrder.sort(
    (a, b) =>
      b.initiative - a.initiative ||
      getEntityDex(b.entityId) - getEntityDex(a.entityId) ||
      a.entityId.localeCompare(b.entityId),
  );
  const nextActiveIndex = currentTurnOwnerId
    ? Math.max(0, nextTurnOrder.findIndex((s) => s.entityId === currentTurnOwnerId))
    : state.combat.activeIndex;

  let next: GameStateSnapshot = {
    ...state,
    rngSeed: seed,
    combat: {
      ...state.combat,
      enemies: nextEnemies,
      battleSkills: { ...(state.combat.battleSkills ?? {}), ...built.battleSkills },
      turnOrder: nextTurnOrder,
      activeIndex: nextActiveIndex,
      threat: nextThreat,
    },
  };

  const names = newEnemies.map((e) => e.name).join(', ');
  next = appendFeed(
    next,
    'combat',
    `Reinforcements joined: ${names}${reason ? ` (${reason})` : ''}!`,
    { pills: ['Reinforcements'] },
  );
  emitCombatEvent(
    {
      type: 'encounter_start',
      actorId: '',
      actorName: 'Reinforcements',
      actorTeam: 'enemy',
      targetIds: newEnemies.map((e) => e.id),
      label: reason || 'Reinforcements!',
      element: 'physical',
      summary: `${names} joined the battle!`,
    },
    next,
  );
  return next;
}

export function endCombatEarly(
  state: GameStateSnapshot,
  outcome: 'fled' | 'yielded' | 'parley',
  summary: string,
  pack: WorldPack,
): GameStateSnapshot {
  if (!state.combat) return state;
  const prevCombat = state.combat;
  const nextEntities = { ...state.entities };

  // Non-lethal yield or truce recovers downed (not dead!) allies at 1 HP
  if (outcome === 'yielded' || outcome === 'parley') {
    for (const id of state.partyIds) {
      const ent = nextEntities[id];
      if (!ent || ent.dead) continue;
      if (ent.downed) {
        nextEntities[id] = {
          ...ent,
          downed: false,
          deathSaves: { successes: 0, failures: 0 },
          statuses: ent.statuses.filter((s) => s.key !== 'downed'),
          pools: { ...ent.pools, hp: Math.max(1, ent.pools.hp) },
        };
      }
    }
  }

  const report = buildBattleOutcomeReport({
    outcome,
    combat: prevCombat,
    state: { ...state, entities: nextEntities },
    pack,
    xpGained: 0,
    goldGained: 0,
    lootNames: [],
    summary,
  });

  let next: GameStateSnapshot = {
    ...state,
    entities: nextEntities,
    pendingRoll: null,
    combat: null,
    lastBattleReport: report,
  };

  next = appendFeed(next, 'combat', summary, {
    pills: [outcome === 'fled' ? 'Escaped' : outcome === 'yielded' ? 'Yielded' : 'Parley'],
  });
  emitCombatEvent(
    {
      type: outcome === 'fled' ? 'flee' : 'yield',
      actorId: state.partyIds[0] ?? '',
      actorName: outcome === 'fled' ? 'Escaped' : outcome === 'yielded' ? 'Yielded' : 'Parley',
      actorTeam: 'party',
      targetIds: [],
      label: outcome.toUpperCase(),
      hit: true,
      element: 'buff',
      summary,
    },
    next,
    prevCombat,
  );
  return next;
}

function resolveVictory(state: GameStateSnapshot, ruleset: Ruleset, pack: WorldPack): GameStateSnapshot {
  if (!state.combat) return state;
  let next = state;
  let totalXp = 0;
  let totalGold = 0;
  const lootSummary: Record<string, number> = {};
  let seed = next.rngSeed;
  let nextInv = next.inventory;
  let nextBounties = next.bounties;
  const questMessages: string[] = [];
  const currShort = ruleset.currencies[0]?.shortLabel ?? 'g';

  for (const enemy of Object.values(state.combat.enemies)) {
    const templateId = enemy.templateId || enemy.id.split('#')[0];
    totalXp += enemy.xpReward ?? 25;

    const killHook = applyQuestEventHook(nextBounties, 'onMobKilled', templateId, 1);
    nextBounties = killHook.bounties;
    questMessages.push(...killHook.updates);

    const kwHook = applyQuestEventHook(
      nextBounties,
      'onEnemyKeywordKilled',
      `${enemy.name} ${enemy.id} ${enemy.blurb ?? ''}`,
      1,
    );
    nextBounties = kwHook.bounties;
    questMessages.push(...kwHook.updates);

    if (enemy.lootTableId) {
      const table = pack.lootTables.find((t) => t.id === enemy.lootTableId);
      if (table) {
        const loot = rollLootTable(seed, table);
        seed = loot.seed;
        totalGold += loot.gold;
        for (const entry of loot.items) {
          nextInv = addItemToInventory(nextInv, entry.itemId, entry.qty, pack);
          lootSummary[entry.itemId] = (lootSummary[entry.itemId] ?? 0) + entry.qty;
          const lootHook = applyQuestEventHook(nextBounties, 'onItemLooted', entry.itemId, entry.qty);
          nextBounties = lootHook.bounties;
          questMessages.push(...lootHook.updates);
        }
      } else if (enemy.goldReward && enemy.goldReward > 0) {
        totalGold += enemy.goldReward;
      }
    } else if (enemy.goldReward && enemy.goldReward > 0) {
      totalGold += enemy.goldReward;
    }
  }

  const nextEntities = { ...next.entities };
  const levelUpMsgs: string[] = [];
  for (const allyId of next.partyIds) {
    const ally = nextEntities[allyId];
    if (!ally) continue;
    // Recover downed/stabilized allies at 1 HP after winning a fight
    let revived = ally;
    if (!ally.dead && ally.downed) {
      revived = {
        ...ally,
        downed: false,
        deathSaves: { successes: 0, failures: 0 },
        statuses: ally.statuses.filter((s) => s.key !== 'downed'),
        pools: { ...ally.pools, hp: Math.max(1, ally.pools.hp) },
      };
    }
    if (!revived.dead) {
      const res = grantXp(revived, totalXp, ruleset, pack);
      const progressed =
        res.leveledUp && !res.entity.isPlayer && (res.entity.buildMode ?? 'auto') === 'auto'
          ? autoInvestSkillPoints(res.entity, ruleset, pack)
          : res.entity;
      nextEntities[allyId] = progressed;
      if (res.leveledUp) {
        levelUpMsgs.push(`${progressed.name} reached Lv ${progressed.level}!`);
      }
    } else {
      nextEntities[allyId] = revived;
    }
  }

  const lootPills = [`+${totalXp} XP`, `+${totalGold}${currShort}`];
  const lootNames: string[] = [];
  for (const [itemId, qty] of Object.entries(lootSummary)) {
    const item = getItemDef(pack, itemId);
    const label = `${qty}x ${item?.name ?? itemId}`;
    lootNames.push(label);
    lootPills.push(`+${qty} ${item?.name ?? itemId}`);
  }

  const finalCombatSnapshot = state.combat;
  const report = buildBattleOutcomeReport({
    outcome: 'victory',
    combat: finalCombatSnapshot,
    state: { ...next, entities: nextEntities },
    pack,
    xpGained: totalXp,
    goldGained: totalGold,
    lootNames,
    summary: `Won ${finalCombatSnapshot.encounterLabel} in ${finalCombatSnapshot.round} round(s). Gained ${totalXp} XP and ${totalGold}${currShort}.`,
  });

  next = {
    ...next,
    rngSeed: seed,
    currencies: {
      ...next.currencies,
      gold: (next.currencies.gold ?? 0) + totalGold,
    },
    entities: nextEntities,
    inventory: nextInv,
    bounties: nextBounties,
    pendingRoll: null,
    combat: null,
    lastBattleReport: report,
  };

  next = appendFeed(next, 'loot', `Victory! Encounter cleared.`, { pills: lootPills });
  for (const msg of levelUpMsgs) {
    next = appendFeed(next, 'system', `⬆ ${msg}`, { pills: ['Level Up'] });
  }
  for (const qm of questMessages) {
    next = appendFeed(next, 'quest', qm, { pills: ['Quest Updated'] });
  }
  emitCombatEvent(
    {
      type: 'victory',
      actorId: next.partyIds[0] ?? '',
      actorName: 'Victory!',
      actorTeam: 'party',
      targetIds: Object.keys(finalCombatSnapshot.enemies),
      label: 'VICTORY!',
      element: 'radiant',
      summary: `Victory! ${lootPills.slice(0, 3).join(' · ')}`,
      lootPills: [...lootPills, ...levelUpMsgs.map((m) => `⬆ ${m}`)],
    },
    next,
    finalCombatSnapshot,
  );
  return next;
}

function checkCombatOutcome(
  state: GameStateSnapshot,
  ruleset: Ruleset,
  pack: WorldPack,
): { state: GameStateSnapshot; ended: boolean } {
  if (!state.combat?.active) return { state, ended: true };

  const anyEnemyAlive = Object.values(state.combat.enemies).some((e) => !e.dead);
  if (!anyEnemyAlive) {
    return { state: resolveVictory(state, ruleset, pack), ended: true };
  }

  const anyAllyStanding = state.partyIds.some((id) => {
    const ent = state.entities[id];
    return ent && !ent.dead && !ent.downed;
  });

  if (!anyAllyStanding) {
    if (state.combat.stakes === 'non_lethal') {
      return {
        state: endCombatEarly(
          state,
          'yielded',
          `The duel concludes — your party yields at 1 HP (${state.combat.encounterLabel}).`,
          pack,
        ),
        ended: true,
      };
    }

    // Hard fail state: party wiped or all downed
    const report = buildBattleOutcomeReport({
      outcome: 'defeat',
      combat: state.combat,
      state,
      pack,
      xpGained: 0,
      goldGained: 0,
      lootNames: [],
      summary: `Party defeated by ${state.combat.encounterLabel} in round ${state.combat.round}.`,
    });
    let next: GameStateSnapshot = {
      ...state,
      pendingRoll: null,
      lastBattleReport: report,
      combat: {
        ...state.combat,
        active: false,
        lastOutcome: 'defeat',
      },
    };
    next = appendFeed(
      next,
      'warning',
      'Party Defeated! All companions are downed or fallen. Undo Last Turn or recover at your starting haven.',
      { pills: ['Defeat'] },
    );
    emitCombatEvent(
      {
        type: 'defeat',
        actorId: '',
        actorName: 'Defeat',
        actorTeam: 'enemy',
        targetIds: [...state.partyIds],
        label: 'DEFEAT',
        element: 'debuff',
        summary: 'Party defeated...',
      },
      next,
    );
    return { state: next, ended: true };
  }

  return { state, ended: false };
}

function buildOptionalModifiers(actor: Entity, ruleset: Ruleset): RollModifierOption[] {
  const mods: RollModifierOption[] = [];
  for (const status of actor.statuses) {
    const def = getStatusDef(ruleset, status.key);
    if (def?.attackRollBonus && def.attackRollBonus !== 0) {
      const sign = def.attackRollBonus > 0 ? `+${def.attackRollBonus}` : `${def.attackRollBonus}`;
      mods.push({
        id: `mod_status_${status.key}`,
        label: `${def.label} (${sign})`,
        expression: sign,
        enabled: true,
      });
    }
  }
  return mods;
}

function executeDamageRoll(
  state: GameStateSnapshot,
  actor: Entity,
  target: Entity,
  options: {
    dice: string;
    statKey: 'atk' | 'mag' | 'def' | 'none';
    mult: number;
    crit: boolean;
    threatFlat?: number;
    threatMult?: number;
    label: string;
  },
  ruleset: Ruleset,
): { state: GameStateSnapshot; damage: number; downedOrKilled: boolean } {
  const dmgRoll = rollDice(state.rngSeed, options.dice);
  let nextSeed = dmgRoll.seed;
  const statVal = options.statKey === 'none' ? 0 : (actor.derived[options.statKey] ?? 0);
  const raw = (dmgRoll.result.total + statVal * 0.65) * options.mult;
  const critRaw = options.crit ? raw * ruleset.diceRules.critDamageMult : raw;
  const defense = options.statKey === 'mag' ? (target.derived.mdef ?? 0) : (target.derived.def ?? 0);
  const takenMult = getDamageTakenMultiplier(target, ruleset);
  const actorPassives = collectEntityPassives(actor);
  const targetIsMarkedOrDebuffed = target.statuses.some((st) => {
    const def = getStatusDef(ruleset, st.key);
    return (def?.damageTakenMult !== undefined && def.damageTakenMult > 1) || def?.kind === 'debuff' || def?.kind === 'dot';
  });
  const markedMult = targetIsMarkedOrDebuffed ? 1 + actorPassives.markedDamageBonusPct : 1;
  const damage = Math.max(1, Math.round((critRaw - defense * 0.45) * takenMult * markedMult));

  const nextHp = Math.max(0, target.pools.hp - damage);
  let updatedTarget: Entity = {
    ...target,
    pools: { ...target.pools, hp: nextHp },
  };

  let downedOrKilled = false;
  if (nextHp <= 0 && !target.dead && !target.downed) {
    downedOrKilled = true;
    if (target.isEnemy) {
      updatedTarget.dead = true;
    } else {
      updatedTarget.downed = true;
      updatedTarget.statuses = [
        ...updatedTarget.statuses.filter((s) => s.key !== 'downed'),
        { key: 'downed', label: 'Downed', remaining: 99, tickType: 'round' },
      ];
    }
  }

  let next = setCombatant({ ...state, rngSeed: nextSeed }, updatedTarget);

  // Apply lifesteal passive bonus to actor
  let lifestealGain = 0;
  if (actorPassives.lifestealPct > 0 && damage > 0 && !actor.dead && !actor.downed) {
    const freshActor = getCombatant(next, actor.id);
    if (freshActor) {
      lifestealGain = Math.max(1, Math.round(damage * actorPassives.lifestealPct));
      const newActorHp = Math.min(freshActor.derived.max_hp ?? 1, freshActor.pools.hp + lifestealGain);
      lifestealGain = newActorHp - freshActor.pools.hp;
      if (lifestealGain > 0) {
        next = setCombatant(next, { ...freshActor, pools: { ...freshActor.pools, hp: newActorHp } });
      }
    }
  }

  if (!actor.isEnemy && target.isEnemy && next.combat) {
    const threatGain = (damage * (options.threatMult ?? 1)) + (options.threatFlat ?? 0);
    next = {
      ...next,
      combat: addThreat(next.combat, target.id, actor.id, threatGain),
    };
  }

  const pills = [`-${damage} HP → ${nextHp}/${target.derived.max_hp}`];
  if (lifestealGain > 0) pills.push(`+${lifestealGain} Lifesteal`);
  if (options.crit) pills.unshift('CRIT!');
  if (downedOrKilled) pills.push(target.isEnemy ? 'Defeated' : 'Downed!');

  next = appendFeed(
    next,
    'combat',
    `${actor.name} hits ${target.name} with ${options.label} for ${damage} dmg.`,
    { pills },
  );

  return { state: next, damage, downedOrKilled };
}

export function resolveBasicAttackWithRoll(
  state: GameStateSnapshot,
  actorId: string,
  targetId: string,
  weaponRange: 'Melee' | 'Close' | 'Far',
  advantageMode: AdvantageMode,
  extraExpressions: string[],
  ruleset: Ruleset,
  pack: WorldPack,
): GameStateSnapshot {
  const actor = getCombatant(state, actorId);
  const target = getCombatant(state, targetId);
  if (!actor || !target || actor.dead || actor.downed || target.dead || !state.combat?.active) return state;
  if (Boolean(actor.isEnemy) === Boolean(target.isEnemy)) return state;
  const actorSlot = getSlot(state.combat, actor.id);
  const targetSlot = getSlot(state.combat, target.id);
  if (!actorSlot || !targetSlot) return state;
  if (!canReachBand(weaponRange, actorSlot.band, targetSlot.band)) return state;

  const hitBonus = actor.derived.hit_bonus ?? 0;
  const formula = formatD20Formula(hitBonus);
  const targetDc = target.derived.evasion ?? 10;
  const critThreshold = actor.derived.crit_threshold ?? ruleset.diceRules.baseCritThreshold;

  const attackRoll = rollDice(state.rngSeed, formula, {
    dc: targetDc,
    critThreshold,
    fumbleThreshold: ruleset.diceRules.fumbleThreshold,
    advantageMode,
    extraExpressions,
  });

  let next: GameStateSnapshot = { ...state, rngSeed: attackRoll.seed };
  next = appendFeed(next, 'dice', `${actor.name} attacks ${target.name} (${weaponRange}): ${attackRoll.result.summary}`, {
    pills: [attackRoll.result.passed ? 'Hit ✓' : 'Miss ✗'],
  });

  if (attackRoll.result.passed) {
    const res = executeDamageRoll(
      next,
      actor,
      target,
      {
        dice: getWeaponDice(actor, pack),
        statKey: actor.role === 'Healer' ? 'mag' : 'atk',
        mult: 1.0,
        crit: attackRoll.result.crit,
        threatMult: actor.role === 'Tank' ? 1.5 : 1.0,
        label: 'Attack',
      },
      ruleset,
    );
    next = res.state;
    emitCombatEvent(
      {
        type: 'attack',
        actorId: actor.id,
        actorName: actor.name,
        actorTeam: actor.isEnemy ? 'enemy' : 'party',
        targetIds: [target.id],
        label: 'Attack',
        hit: true,
        crit: attackRoll.result.crit,
        value: res.damage,
        isRanged: weaponRange !== 'Melee',
        element: actor.role === 'Healer' ? 'radiant' : 'physical',
        summary: `${actor.name} → ${target.name} (-${res.damage}${attackRoll.result.crit ? ' CRIT!' : ''})`,
      },
      next,
    );
  } else {
    next = appendFeed(next, 'combat', `${actor.name}'s attack misses ${target.name}.`);
    emitCombatEvent(
      {
        type: 'attack',
        actorId: actor.id,
        actorName: actor.name,
        actorTeam: actor.isEnemy ? 'enemy' : 'party',
        targetIds: [target.id],
        label: 'Attack',
        hit: false,
        fumble: attackRoll.result.fumble,
        isRanged: weaponRange !== 'Melee',
        element: actor.role === 'Healer' ? 'radiant' : 'physical',
        summary: `${actor.name}'s attack missed ${target.name}!`,
      },
      next,
    );
  }

  return next;
}

export function resolveSkillWithRoll(
  state: GameStateSnapshot,
  actorId: string,
  skillId: string,
  targetId: string,
  advantageMode: AdvantageMode,
  extraExpressions: string[],
  ruleset: Ruleset,
  pack: WorldPack,
): GameStateSnapshot {
  const actor = getCombatant(state, actorId);
  const skill = getSkillDef(pack, skillId, state.combat, actor);
  if (!actor || !skill || actor.dead || actor.downed) return state;

  const inCombat = Boolean(state.combat?.active);
  if (inCombat) {
    if (!getSlot(state.combat!, actor.id)) return state;
  } else if (!state.partyIds.includes(actor.id)) {
    return state;
  }

  const ownsSkill =
    Boolean(actor.isEnemy) ||
    actor.skillIds.includes(skill.id) ||
    Boolean(actor.equippedSkillIds?.includes(skill.id)) ||
    Boolean(state.combat?.battleSkills?.[skill.id]);
  if (!ownsSkill) {
    return appendFeed(state, 'warning', `${actor.name} does not know ${skill.name}!`);
  }

  if ((actor.cooldowns[skill.id] ?? 0) > 0) {
    return appendFeed(state, 'warning', `${skill.name} is on cooldown (${actor.cooldowns[skill.id]}t).`);
  }

  if (skill.mpCost > 0 && isEntitySilenced(actor, ruleset)) {
    return appendFeed(state, 'warning', `${actor.name} is Silenced and cannot use ${skill.name}!`);
  }

  if (actor.pools.mp < skill.mpCost) {
    return appendFeed(state, 'warning', `${actor.name} lacks MP for ${skill.name}.`);
  }

  // Validate targets BEFORE paying MP/CD
  if (skill.targetType === 'single_ally') {
    const candidate = getCombatant(state, targetId);
    const validPresence = inCombat ? Boolean(candidate && getSlot(state.combat!, candidate.id)) : Boolean(candidate && state.partyIds.includes(candidate.id));
    if (!candidate || !validPresence || candidate.dead || Boolean(candidate.isEnemy) !== Boolean(actor.isEnemy)) {
      return appendFeed(state, 'warning', `${skill.name} can only target an ally!`);
    }
  } else if (skill.targetType === 'single_enemy') {
    if (!inCombat || !state.combat) return state;
    const candidate = getCombatant(state, targetId);
    const actorSlot = getSlot(state.combat, actor.id);
    const targetSlot = candidate ? getSlot(state.combat, candidate.id) : undefined;
    if (!candidate || !actorSlot || !targetSlot || candidate.dead || Boolean(candidate.isEnemy) === Boolean(actor.isEnemy)) {
      return appendFeed(state, 'warning', `${skill.name} requires a valid enemy target.`);
    }
    if (!canReachBand(skill.range, actorSlot.band, targetSlot.band)) {
      return appendFeed(state, 'warning', `${candidate.name} is out of ${skill.range} range!`);
    }
  } else if (skill.targetType === 'all_enemies') {
    if (!inCombat || !state.combat) return state;
    const hasLiving = actor.isEnemy
      ? state.partyIds.some((id) => {
          const e = state.entities[id];
          return Boolean(e && !e.dead && !e.downed);
        })
      : Object.values(state.combat.enemies).some((e) => !e.dead);
    if (!hasLiving) return state;
  }

  // Pay MP and set cooldown immediately (respecting passive cooldownReduction, min 1)
  const actorPassives = collectEntityPassives(actor);
  const effectiveCooldown =
    skill.cooldown > 0 ? Math.max(1, skill.cooldown - actorPassives.cooldownReduction) : 0;
  let paidActor: Entity = {
    ...actor,
    pools: { ...actor.pools, mp: Math.max(0, actor.pools.mp - skill.mpCost) },
    cooldowns: effectiveCooldown > 0 ? { ...actor.cooldowns, [skill.id]: effectiveCooldown + 1 } : actor.cooldowns,
  };
  let next = setCombatant(state, paidActor);

  // Self buffs / heals / cleanses
  if (skill.targetType === 'self') {
    const pills: string[] = [];
    if (skill.mpCost) pills.push(`-${skill.mpCost} MP`);
    let healed = 0;

    if (skill.healBase || skill.healDice || skill.healMult) {
      const dicePart = skill.healDice ? rollDice(next.rngSeed, skill.healDice) : { result: { total: 0 }, seed: next.rngSeed };
      next = { ...next, rngSeed: dicePart.seed };
      const power = skill.powerStat === 'none' ? 0 : (paidActor.derived[skill.powerStat] ?? 0);
      const rawHealBase = (skill.healBase ?? 0) + power * (skill.healMult ?? 0) + dicePart.result.total;
      const rawHeal = Math.max(1, Math.round(rawHealBase * (1 + actorPassives.healBonusPct)));
      const maxHp = paidActor.derived.max_hp ?? 1;
      const newHp = Math.min(maxHp, paidActor.pools.hp + rawHeal);
      healed = newHp - paidActor.pools.hp;
      paidActor = { ...paidActor, pools: { ...paidActor.pools, hp: newHp } };
      pills.push(`+${healed} HP → ${newHp}/${maxHp}`);
      if (next.combat && !actor.isEnemy && healed > 0) {
        next = { ...next, combat: addThreatToAllEnemies(next.combat, actor.id, Math.round(healed * 0.5)) };
      }
    }

    if (skill.cleanseStatuses?.length) {
      const beforeLen = paidActor.statuses.length;
      paidActor = recalculateEntityDerived(
        { ...paidActor, statuses: paidActor.statuses.filter((s) => !skill.cleanseStatuses!.includes(s.key)) },
        ruleset,
        pack,
      );
      if (paidActor.statuses.length < beforeLen) pills.push('Cleansed');
    }

    let appliedLabel: string | undefined;
    if (skill.applyStatus) {
      const applied = applyStatusEffect(
        paidActor,
        skill.applyStatus.key,
        skill.applyStatus.duration,
        paidActor.id,
        ruleset,
        pack,
      );
      paidActor = applied.entity;
      appliedLabel = applied.label;
      pills.push(applied.label);
    }

    next = setCombatant(next, paidActor);
    if (skill.threatFlat && next.combat && !actor.isEnemy) {
      next = { ...next, combat: addThreatToAllEnemies(next.combat, actor.id, skill.threatFlat) };
    }
    const selfMsg =
      healed > 0
        ? `${actor.name} uses ${skill.name} (+${healed} HP${appliedLabel ? `, ${appliedLabel}` : ''}).`
        : appliedLabel
          ? `${actor.name} uses ${skill.name} and gains ${appliedLabel}.`
          : `${actor.name} uses ${skill.name}.`;
    next = appendFeed(next, 'combat', selfMsg, { pills: pills.length ? pills : ['Free'] });
    emitCombatEvent(
      {
        type: healed > 0 ? 'heal' : 'buff',
        actorId: actor.id,
        actorName: actor.name,
        actorTeam: actor.isEnemy ? 'enemy' : 'party',
        targetIds: [actor.id],
        label: skill.name,
        value: healed > 0 ? healed : undefined,
        statusKey: skill.applyStatus?.key,
        statusLabel: appliedLabel,
        element: inferSkillElement(skill),
        summary: healed > 0 ? `${actor.name} restores +${healed} HP!` : `${actor.name} uses ${skill.name}!`,
      },
      next,
    );
    return next;
  }

  if (skill.targetType === 'single_ally' || skill.targetType === 'all_allies') {
    const targets: Entity[] =
      skill.targetType === 'all_allies'
        ? actor.isEnemy
          ? Object.values(next.combat?.enemies ?? {}).filter((e) => !e.dead)
          : next.partyIds.map((id) => next.entities[id]).filter((e): e is Entity => Boolean(e && !e.dead))
        : (() => {
            const t = getCombatant(next, targetId);
            return t && !t.dead && Boolean(t.isEnemy) === Boolean(actor.isEnemy) ? [t] : [];
          })();

    for (let t of targets) {
      const pills: string[] = [];
      let healed = 0;

      if (skill.healBase || skill.healDice || skill.healMult) {
        const dicePart = skill.healDice ? rollDice(next.rngSeed, skill.healDice) : { result: { total: 0 }, seed: next.rngSeed };
        next = { ...next, rngSeed: dicePart.seed };
        const power = skill.powerStat === 'none' ? 0 : (paidActor.derived[skill.powerStat] ?? 0);
        const rawHealBase = (skill.healBase ?? 0) + power * (skill.healMult ?? 0) + dicePart.result.total;
        const rawHeal = Math.max(1, Math.round(rawHealBase * (1 + actorPassives.healBonusPct)));

        if (t.downed && skill.revivesDowned) {
          t = {
            ...t,
            downed: false,
            deathSaves: { successes: 0, failures: 0 },
            statuses: t.statuses.filter((s) => s.key !== 'downed'),
          };
          pills.push('Revived!');
        }

        const maxHp = t.derived.max_hp ?? 1;
        const newHp = Math.min(maxHp, t.pools.hp + rawHeal);
        healed = newHp - t.pools.hp;
        t = { ...t, pools: { ...t.pools, hp: newHp } };
        pills.push(`+${healed} HP → ${newHp}/${maxHp}`);

        // MMO Healing threat = 0.5x heal to all living enemies
        if (next.combat && !actor.isEnemy && healed > 0) {
          next = { ...next, combat: addThreatToAllEnemies(next.combat, actor.id, Math.round(healed * 0.5)) };
        }
      }

      if (skill.applyStatus) {
        const applied = applyStatusEffect(t, skill.applyStatus.key, skill.applyStatus.duration, actor.id, ruleset, pack);
        t = applied.entity;
        pills.push(applied.label);
      }

      if (skill.cleanseStatuses?.length) {
        t = recalculateEntityDerived(
          { ...t, statuses: t.statuses.filter((s) => !skill.cleanseStatuses!.includes(s.key)) },
          ruleset,
          pack,
        );
      }

      next = setCombatant(next, t);
      next = appendFeed(next, 'combat', `${actor.name} casts ${skill.name} on ${t.name}.`, { pills });
      if (skill.targetType === 'single_ally') {
        emitCombatEvent(
          {
            type: skill.healBase || skill.healDice || skill.healMult ? 'heal' : 'buff',
            actorId: actor.id,
            actorName: actor.name,
            actorTeam: actor.isEnemy ? 'enemy' : 'party',
            targetIds: [t.id],
            label: skill.name,
            value: healed > 0 ? healed : undefined,
            statusKey: skill.applyStatus?.key,
            statusLabel: skill.applyStatus ? getStatusDef(ruleset, skill.applyStatus.key)?.label : undefined,
            isRanged: true,
            element: inferSkillElement(skill),
            summary:
              healed > 0
                ? `${actor.name} heals ${t.name} (+${healed} HP)!`
                : `${actor.name} casts ${skill.name} on ${t.name}!`,
          },
          next,
        );
      }
    }
    if (skill.targetType === 'all_allies' && targets.length > 0) {
      const isHealSkill = Boolean(skill.healBase || skill.healDice || skill.healMult || skill.tag === 'heal');
      emitCombatEvent(
        {
          type: isHealSkill ? 'heal' : 'buff',
          actorId: actor.id,
          actorName: actor.name,
          actorTeam: actor.isEnemy ? 'enemy' : 'party',
          targetIds: targets.map((t) => t.id),
          label: skill.name,
          statusKey: skill.applyStatus?.key,
          statusLabel: skill.applyStatus ? getStatusDef(ruleset, skill.applyStatus.key)?.label : undefined,
          isRanged: true,
          isAoe: true,
          element: inferSkillElement(skill),
          summary: actor.isEnemy
            ? `${actor.name} casts ${skill.name} on their allies!`
            : `${actor.name} casts ${skill.name} on the party!`,
        },
        next,
      );
    }
    return next;
  }

  // Offensive skills (single_enemy or all_enemies)
  if (!next.combat) return next;
  const targets: Entity[] =
    skill.targetType === 'all_enemies'
      ? actor.isEnemy
        ? next.partyIds.map((id) => next.entities[id]).filter((e): e is Entity => Boolean(e && !e.dead && !e.downed))
        : Object.values(next.combat.enemies).filter((e) => !e.dead)
      : (() => {
          const t = getCombatant(next, targetId);
          return t && !t.dead ? [t] : [];
        })();

  if (targets.length === 0) return next;

  for (const target of targets) {
    let hit = true;
    let crit = false;
    let fumble = false;
    let dmgValue: number | undefined;
    let appliedStatusKey: string | undefined;
    let appliedStatusLabel: string | undefined;

    if (!skill.autoHit) {
      const hitBonus = (paidActor.derived.hit_bonus ?? 0) + (skill.attackBonus ?? 0);
      const targetDc = target.derived.evasion ?? 10;
      const roll = rollDice(next.rngSeed, formatD20Formula(hitBonus), {
        dc: targetDc,
        critThreshold: paidActor.derived.crit_threshold ?? ruleset.diceRules.baseCritThreshold,
        fumbleThreshold: ruleset.diceRules.fumbleThreshold,
        advantageMode,
        extraExpressions,
      });
      next = { ...next, rngSeed: roll.seed };
      hit = Boolean(roll.result.passed);
      crit = roll.result.crit;
      fumble = roll.result.fumble;
      next = appendFeed(next, 'dice', `${actor.name} uses ${skill.name} on ${target.name}: ${roll.result.summary}`, {
        pills: [hit ? 'Hit ✓' : 'Miss ✗'],
      });
    }

    if (hit) {
      if (skill.damageDice || skill.damageMult) {
        const res = executeDamageRoll(
          next,
          paidActor,
          target,
          {
            dice: skill.damageDice ?? '1d4',
            statKey: skill.powerStat,
            mult: skill.damageMult ?? 1.0,
            crit,
            threatFlat: skill.threatFlat,
            threatMult: skill.threatMult,
            label: skill.name,
          },
          ruleset,
        );
        next = res.state;
        dmgValue = res.damage;
      } else if (skill.threatFlat && next.combat && !actor.isEnemy && target.isEnemy) {
        next = { ...next, combat: addThreat(next.combat, target.id, actor.id, skill.threatFlat) };
      }

      const refreshedTarget = getCombatant(next, target.id);
      if (skill.applyStatus && refreshedTarget && !refreshedTarget.dead && !refreshedTarget.downed) {
        let shouldApply = true;
        if (skill.applyStatus.chance !== undefined && skill.applyStatus.chance < 1) {
          const check = nextRandom(next.rngSeed);
          next = { ...next, rngSeed: check.seed };
          shouldApply = check.value <= skill.applyStatus.chance;
        }
        if (shouldApply) {
          const statusTarget = skill.applyStatus.target === 'self' ? getCombatant(next, actor.id)! : refreshedTarget;
          const applied = applyStatusEffect(
            statusTarget,
            skill.applyStatus.key,
            skill.applyStatus.duration,
            actor.id,
            ruleset,
            pack,
          );
          next = setCombatant(next, applied.entity);
          appliedStatusKey = skill.applyStatus.key;
          appliedStatusLabel = applied.label;
          next = appendFeed(next, 'combat', `${statusTarget.name} is afflicted with ${applied.label}!`, {
            pills: [applied.label],
          });
        }
      }
    } else {
      next = appendFeed(next, 'combat', `${skill.name} missed ${target.name}.`);
    }

    emitCombatEvent(
      {
        type: 'skill',
        actorId: actor.id,
        actorName: actor.name,
        actorTeam: actor.isEnemy ? 'enemy' : 'party',
        targetIds: [target.id],
        label: skill.name,
        hit,
        crit,
        fumble,
        value: dmgValue,
        statusKey: appliedStatusKey,
        statusLabel: appliedStatusLabel,
        isRanged: skill.range !== 'Melee',
        isAoe: skill.targetType === 'all_enemies',
        element: inferSkillElement(skill),
        summary: hit
          ? `${actor.name} · ${skill.name} → ${target.name}${dmgValue ? ` (-${dmgValue}${crit ? ' CRIT!' : ''})` : ''}${appliedStatusLabel ? ` [${appliedStatusLabel}]` : ''}`
          : `${actor.name} · ${skill.name} missed ${target.name}!`,
      },
      next,
    );
  }

  return next;
}

export function resolveDeathSave(
  state: GameStateSnapshot,
  actorId: string,
  advantageMode: AdvantageMode,
  extraExpressions: string[],
  ruleset: Ruleset,
): GameStateSnapshot {
  const actor = getCombatant(state, actorId);
  if (!actor || !actor.downed || actor.dead) return state;

  const roll = rollDice(state.rngSeed, '1d20', {
    dc: ruleset.diceRules.deathSaveDc,
    advantageMode,
    extraExpressions,
  });
  let next: GameStateSnapshot = { ...state, rngSeed: roll.seed };
  let successes = actor.deathSaves.successes;
  let failures = actor.deathSaves.failures;
  let hp = actor.pools.hp;
  let downed = true;
  let dead = false;
  let statuses = actor.statuses;
  let note = '';

  if (roll.result.crit) {
    hp = 1;
    downed = false;
    successes = 0;
    failures = 0;
    statuses = statuses.filter((s) => s.key !== 'downed');
    note = `${actor.name} surges back up at 1 HP!`;
  } else if (roll.result.fumble) {
    failures += 2;
    note = `Critical failure! ${actor.name} takes 2 Death Save failures (${failures}/${ruleset.diceRules.deathSaveFailuresNeeded}).`;
  } else if (roll.result.passed) {
    successes += 1;
    note = `${actor.name} clings to life (${successes}/${ruleset.diceRules.deathSaveSuccessesNeeded} saves).`;
  } else {
    failures += 1;
    note = `${actor.name} slips closer to death (${failures}/${ruleset.diceRules.deathSaveFailuresNeeded} fails).`;
  }

  if (failures >= ruleset.diceRules.deathSaveFailuresNeeded) {
    dead = true;
    downed = false;
    statuses = statuses.filter((s) => s.key !== 'downed');
    note = `${actor.name} has perished!`;
  } else if (successes >= ruleset.diceRules.deathSaveSuccessesNeeded) {
    successes = ruleset.diceRules.deathSaveSuccessesNeeded;
    note = `${actor.name} is stabilized (needs healing to rejoin the fight).`;
  }

  next = setCombatant(next, {
    ...actor,
    pools: { ...actor.pools, hp },
    downed,
    dead,
    deathSaves: { successes, failures },
    statuses,
  });

  next = appendFeed(next, 'dice', `Death Save (${actor.name}): ${roll.result.summary} — ${note}`, {
    pills: [dead ? 'Fallen' : !downed ? 'Revived!' : `✓${successes} ✗${failures}`],
  });
  emitCombatEvent(
    {
      type: 'death_save',
      actorId: actor.id,
      actorName: actor.name,
      actorTeam: actor.isEnemy ? 'enemy' : 'party',
      targetIds: [actor.id],
      label: 'Death Save',
      hit: Boolean(roll.result.passed || roll.result.crit),
      crit: roll.result.crit,
      element: roll.result.crit ? 'heal' : 'debuff',
      summary: note,
    },
    next,
  );
  return next;
}

export function resolveFleeAttempt(
  state: GameStateSnapshot,
  actorId: string,
  advantageMode: AdvantageMode,
  extraExpressions: string[],
  guaranteed = false,
): GameStateSnapshot {
  const actor = getCombatant(state, actorId);
  if (!actor || !state.combat) return state;

  if (guaranteed) {
    let next: GameStateSnapshot = { ...state, combat: null, pendingRoll: null };
    next = appendFeed(next, 'combat', `${actor.name} pops a Smoke Bomb — the party escapes cleanly!`, {
      pills: ['Escaped'],
    });
    emitCombatEvent(
      {
        type: 'flee',
        actorId: actor.id,
        actorName: actor.name,
        actorTeam: 'party',
        targetIds: [],
        label: 'Smoke Bomb!',
        hit: true,
        element: 'buff',
        summary: 'Escaped cleanly!',
      },
      next,
      state.combat,
    );
    return next;
  }

  const dc = 10 + Math.min(4, Object.values(state.combat.enemies).filter((e) => !e.dead).length);
  const dexMod = Math.floor(((actor.baseAttributes.dex ?? 10) - 8) / 2);
  const roll = rollDice(state.rngSeed, formatD20Formula(dexMod), {
    dc,
    advantageMode,
    extraExpressions,
  });
  let next: GameStateSnapshot = { ...state, rngSeed: roll.seed };
  next = appendFeed(next, 'dice', `${actor.name} attempts to flee: ${roll.result.summary}`, {
    pills: [roll.result.passed ? 'Escaped ✓' : 'Blocked ✗'],
  });

  if (roll.result.passed) {
    const prevCombat = next.combat;
    next = { ...next, combat: null, pendingRoll: null };
    next = appendFeed(next, 'combat', 'The party breaks away from combat.');
    emitCombatEvent(
      {
        type: 'flee',
        actorId: actor.id,
        actorName: actor.name,
        actorTeam: 'party',
        targetIds: [],
        label: 'Escaped!',
        hit: true,
        element: 'buff',
        summary: `${actor.name} escapes with the party!`,
      },
      next,
      prevCombat ?? undefined,
    );
  } else {
    next = appendFeed(next, 'combat', 'Enemies cut off the retreat!');
    emitCombatEvent(
      {
        type: 'flee',
        actorId: actor.id,
        actorName: actor.name,
        actorTeam: 'party',
        targetIds: [],
        label: 'Blocked!',
        hit: false,
        element: 'debuff',
        summary: 'Retreat cut off!',
      },
      next,
    );
  }
  return next;
}

export function moveCombatantBand(
  state: GameStateSnapshot,
  actorId: string,
  direction: 'advance' | 'retreat',
): GameStateSnapshot {
  if (!state.combat) return state;
  const actor = getCombatant(state, actorId);
  const slot = getSlot(state.combat, actorId);
  if (!actor || !slot) return state;

  const order: ('Melee' | 'Close' | 'Far')[] = ['Melee', 'Close', 'Far'];
  const currentIdx = order.indexOf(slot.band);
  const nextIdx = direction === 'advance' ? Math.max(0, currentIdx - 1) : Math.min(2, currentIdx + 1);
  if (nextIdx === currentIdx) return state;

  const nextBand = order[nextIdx];
  const turnOrder = state.combat.turnOrder.map((s) =>
    s.entityId === actorId ? { ...s, band: nextBand, movedThisTurn: true } : s,
  );
  let next: GameStateSnapshot = { ...state, combat: { ...state.combat, turnOrder } };
  next = appendFeed(next, 'combat', `${actor.name} shifts to ${nextBand} range.`, { pills: [nextBand] });
  emitCombatEvent(
    {
      type: 'move',
      actorId: actor.id,
      actorName: actor.name,
      actorTeam: actor.isEnemy ? 'enemy' : 'party',
      targetIds: [actor.id],
      label: nextBand,
      element: 'buff',
      summary: `${actor.name} moves to ${nextBand} band.`,
    },
    next,
  );
  return next;
}

/**
 * Closes distance when an actor is already at Melee and its target remains at Close/Far.
 * Shifts the target one band toward Melee while marking the actor as having moved this turn.
 */
export function closeInOnTarget(
  state: GameStateSnapshot,
  actorId: string,
  targetId: string,
): GameStateSnapshot {
  if (!state.combat) return state;
  const actor = getCombatant(state, actorId);
  const target = getCombatant(state, targetId);
  const actorSlot = getSlot(state.combat, actorId);
  const targetSlot = getSlot(state.combat, targetId);
  if (!actor || !target || !actorSlot || !targetSlot) return state;
  if (actorSlot.band !== 'Melee' || targetSlot.band === 'Melee') return state;

  const order: ('Melee' | 'Close' | 'Far')[] = ['Melee', 'Close', 'Far'];
  const targetIdx = order.indexOf(targetSlot.band);
  const nextBand = order[Math.max(0, targetIdx - 1)];
  if (nextBand === targetSlot.band) return state;

  const turnOrder = state.combat.turnOrder.map((s) => {
    if (s.entityId === actorId) return { ...s, movedThisTurn: true };
    if (s.entityId === targetId) return { ...s, band: nextBand };
    return s;
  });
  let next: GameStateSnapshot = { ...state, combat: { ...state.combat, turnOrder } };
  next = appendFeed(next, 'combat', `${actor.name} closes in on ${target.name} (${nextBand} range).`, {
    pills: [nextBand],
  });
  emitCombatEvent(
    {
      type: 'move',
      actorId: actor.id,
      actorName: actor.name,
      actorTeam: actor.isEnemy ? 'enemy' : 'party',
      targetIds: [target.id],
      label: nextBand,
      element: 'buff',
      summary: `${actor.name} closes in on ${target.name} (${nextBand})!`,
    },
    next,
  );
  return next;
}

function moveOrCloseIn(
  state: GameStateSnapshot,
  actorId: string,
  direction: 'advance' | 'retreat',
  targetId?: string,
): { state: GameStateSnapshot; moved: boolean } {
  if (!state.combat) return { state, moved: false };
  const beforeActorBand = getSlot(state.combat, actorId)?.band;
  const beforeTargetBand = targetId ? getSlot(state.combat, targetId)?.band : undefined;
  const next =
    direction === 'advance' &&
    beforeActorBand === 'Melee' &&
    targetId &&
    beforeTargetBand &&
    beforeTargetBand !== 'Melee'
      ? closeInOnTarget(state, actorId, targetId)
      : moveCombatantBand(state, actorId, direction);
  const afterActorBand = next.combat ? getSlot(next.combat, actorId)?.band : undefined;
  const afterTargetBand = next.combat && targetId ? getSlot(next.combat, targetId)?.band : undefined;
  const moved = beforeActorBand !== afterActorBand || beforeTargetBand !== afterTargetBand;
  return { state: next, moved };
}

export function applyGuardAction(
  state: GameStateSnapshot,
  actorId: string,
  ruleset: Ruleset,
  pack: WorldPack,
): GameStateSnapshot {
  const actor = getCombatant(state, actorId);
  if (!actor) return state;
  const maxMp = Math.max(0, actor.derived.max_mp ?? 0);
  const mpGain = maxMp > 0 ? Math.max(2, Math.round(maxMp * 0.08)) : 0;
  const nextMp = Math.min(maxMp, actor.pools.mp + mpGain);
  const actualMpGain = nextMp - actor.pools.mp;
  const withMp: Entity = { ...actor, pools: { ...actor.pools, mp: nextMp } };
  const applied = applyStatusEffect(withMp, 'guarding', 2, actor.id, ruleset, pack);
  const pills = ['Guarding'];
  if (actualMpGain > 0) pills.push(`+${actualMpGain} MP`);
  const next = appendFeed(
    state.combat && !actor.isEnemy
      ? { ...setCombatant(state, applied.entity), combat: addThreatToAllEnemies(state.combat, actor.id, actor.role === 'Tank' ? 14 : 4) }
      : setCombatant(state, applied.entity),
    'combat',
    `${actor.name} raises guard (+4 DEF, -35% damage taken${actualMpGain > 0 ? `, +${actualMpGain} MP` : ''}).`,
    { pills },
  );
  emitCombatEvent(
    {
      type: 'guard',
      actorId: actor.id,
      actorName: actor.name,
      actorTeam: actor.isEnemy ? 'enemy' : 'party',
      targetIds: [actor.id],
      label: 'Guard',
      statusKey: 'guarding',
      statusLabel: 'Guarding',
      element: 'shield',
      summary: `${actor.name} raises guard${actualMpGain > 0 ? ` (+${actualMpGain} MP)` : ''}!`,
    },
    next,
  );
  return next;
}

export function useConsumableItem(
  state: GameStateSnapshot,
  userId: string,
  targetId: string,
  itemId: string,
  ruleset: Ruleset,
  pack: WorldPack,
): GameStateSnapshot {
  const item = getItemDef(pack, itemId);
  const user = getCombatant(state, userId);
  const target = getCombatant(state, targetId);
  if (!item?.consumableEffect || !user || !target) {
    return appendFeed(state, 'warning', 'Cannot use that item right now.');
  }
  if (user.dead || user.downed || user.isEnemy) {
    return appendFeed(state, 'warning', `${user.name} cannot use items right now.`);
  }
  if (target.isEnemy) {
    return appendFeed(state, 'warning', `${item.name} can only be used on party members.`);
  }

  const inCombat = Boolean(state.combat?.active);
  if (inCombat && (!state.partyIds.includes(user.id) || !state.partyIds.includes(target.id))) {
    return appendFeed(state, 'warning', `${item.name} can only target active party members.`);
  }
  if (inCombat && !item.consumableEffect.usableInCombat) {
    return appendFeed(state, 'warning', `${item.name} can only be used outside combat.`);
  }
  if (!inCombat && !item.consumableEffect.usableOutOfCombat) {
    return appendFeed(state, 'warning', `${item.name} can only be used during combat.`);
  }
  const eff = item.consumableEffect;
  if (!eff.partyHealHp && !eff.guaranteedFlee && target.dead) {
    return appendFeed(state, 'warning', `${target.name} has already fallen — ${item.name} has no effect.`);
  }

  const removed = removeItemFromInventory(state.inventory, itemId, 1);
  if (!removed.ok) {
    return appendFeed(state, 'warning', `Out of ${item.name}.`);
  }

  let next: GameStateSnapshot = { ...state, inventory: removed.inventory };
  const pills: string[] = [`-1 ${item.name}`];

  if (eff.partyHealHp && !inCombat) {
    for (const id of next.partyIds) {
      const ally = next.entities[id];
      if (!ally || ally.dead) continue;
      const newHp = Math.min(ally.derived.max_hp ?? 1, ally.pools.hp + eff.partyHealHp);
      next = setCombatant(next, { ...ally, pools: { ...ally.pools, hp: newHp } });
    }
    return appendFeed(next, 'system', `Party shares ${item.name} (+${eff.partyHealHp} HP each).`, { pills });
  }

  let updated = target;
  if (eff.healHp) {
    if (updated.downed && eff.revivesDowned) {
      updated = {
        ...updated,
        downed: false,
        deathSaves: { successes: 0, failures: 0 },
        statuses: updated.statuses.filter((s) => s.key !== 'downed'),
      };
      pills.push('Revived!');
    }
    const maxHp = updated.derived.max_hp ?? 1;
    const newHp = Math.min(maxHp, updated.pools.hp + eff.healHp);
    const gain = newHp - updated.pools.hp;
    updated = { ...updated, pools: { ...updated.pools, hp: newHp } };
    pills.push(`+${gain} HP → ${newHp}/${maxHp}`);
  }
  if (eff.healMp) {
    const maxMp = updated.derived.max_mp ?? 0;
    const newMp = Math.min(maxMp, updated.pools.mp + eff.healMp);
    const gain = newMp - updated.pools.mp;
    updated = { ...updated, pools: { ...updated.pools, mp: newMp } };
    pills.push(`+${gain} MP → ${newMp}/${maxMp}`);
  }
  if (eff.cleanseStatuses?.length) {
    updated = recalculateEntityDerived(
      { ...updated, statuses: updated.statuses.filter((s) => !eff.cleanseStatuses!.includes(s.key)) },
      ruleset,
      pack,
    );
    pills.push('Cleansed');
  }
  if (eff.applyStatus) {
    const applied = applyStatusEffect(updated, eff.applyStatus.key, eff.applyStatus.duration, user.id, ruleset, pack);
    updated = applied.entity;
    pills.push(applied.label);
  }
  next = setCombatant(next, updated);

  if (eff.dropThreatPct && next.combat) {
    let combat = next.combat;
    const mult = Math.max(0, 1 - eff.dropThreatPct / 100);
    for (const enemyId of Object.keys(combat.enemies)) {
      const prevRow = combat.threat[enemyId] ?? {};
      if (prevRow[user.id] !== undefined) {
        combat = {
          ...combat,
          threat: {
            ...combat.threat,
            [enemyId]: { ...prevRow, [user.id]: Math.round(prevRow[user.id] * mult) },
          },
        };
      }
    }
    next = { ...next, combat };
  }

  if (eff.guaranteedFlee && inCombat) {
    return resolveFleeAttempt(next, user.id, 'normal', [], true);
  }

  next = appendFeed(next, 'combat', `${user.name} uses ${item.name} on ${target.name}.`, { pills });
  if (inCombat) {
    emitCombatEvent(
      {
        type: eff.healHp ? 'heal' : 'buff',
        actorId: user.id,
        actorName: user.name,
        actorTeam: user.isEnemy ? 'enemy' : 'party',
        targetIds: [target.id],
        label: item.name,
        value: eff.healHp,
        element: eff.healHp ? 'heal' : 'buff',
        summary: `${user.name} uses ${item.name} on ${target.name}!`,
      },
      next,
    );
  }
  return next;
}

/**
 * Bounded ad-hoc combat action (ready for Milestone 3 LLM improvisations like "drop the chandelier").
 * Always clamped by ruleset safetyBounds.
 */
export function executeBoundedAdHocAction(
  state: GameStateSnapshot,
  actorId: string,
  targetId: string,
  requestedDamage: number,
  description: string,
  statusKey: string | undefined,
  statusDuration: number | undefined,
  ruleset: Ruleset,
  pack: WorldPack,
): { state: GameStateSnapshot; clampedNotes: string[] } {
  const clampedNotes: string[] = [];
  const actor = getCombatant(state, actorId);
  const target = getCombatant(state, targetId);
  if (!actor || !target || !state.combat?.active) {
    return { state, clampedNotes: ['No active target'] };
  }
  if (actor.dead || actor.downed) {
    return { state, clampedNotes: [`${actor.name} cannot act while fallen`] };
  }
  if (target.dead) {
    return { state, clampedNotes: [`${target.name} is already defeated`] };
  }
  if (!getSlot(state.combat, actor.id) || !getSlot(state.combat, target.id)) {
    return { state, clampedNotes: ['Actor and target must be in the active encounter'] };
  }
  if (actor.isEnemy) {
    return { state, clampedNotes: ['Only party members can perform ad-hoc actions'] };
  }
  if (Boolean(actor.isEnemy) === Boolean(target.isEnemy)) {
    return { state, clampedNotes: ['Ad-hoc damage must target the opposing team'] };
  }

  const maxDmg = Math.max(1, actor.level * ruleset.safetyBounds.maxAdHocDamagePerLevel);
  const safeDmg = Math.min(Math.max(0, Math.round(requestedDamage)), maxDmg);
  if (safeDmg !== requestedDamage) {
    clampedNotes.push(`Damage clamped from ${requestedDamage} to ${safeDmg} (max ${maxDmg})`);
  }

  const validStatusDef = statusKey
    ? ruleset.statusEffects.find((s) => s.key === statusKey)
    : undefined;
  if (statusKey && !validStatusDef) {
    clampedNotes.push(`Unknown status "${statusKey}" ignored`);
  }

  let next = state;
  if (safeDmg > 0 || validStatusDef) {
    let updated: Entity = target;
    if (safeDmg > 0) {
      const newHp = Math.max(0, target.pools.hp - safeDmg);
      const dead = Boolean(target.isEnemy && newHp <= 0);
      const downed = !target.isEnemy && newHp <= 0;
      updated = {
        ...updated,
        pools: { ...updated.pools, hp: newHp },
        dead: updated.dead || dead,
        downed: updated.downed || downed,
      };
      if (downed && !target.downed) {
        updated = applyStatusEffect(updated, 'downed', 99, actor.id, ruleset, pack).entity;
      }
    }
    if (validStatusDef && !updated.dead) {
      const maxDur = ruleset.safetyBounds.maxAdHocStatusDuration;
      const safeDur = Math.min(Math.max(1, Math.round(statusDuration ?? 2)), maxDur);
      if (statusDuration !== undefined && safeDur !== statusDuration) {
        clampedNotes.push(`Status duration clamped from ${statusDuration} to ${safeDur}`);
      }
      updated = applyStatusEffect(updated, validStatusDef.key, safeDur, actor.id, ruleset, pack).entity;
    }
    next = setCombatant(next, updated);
    const effectText =
      safeDmg > 0
        ? `-${safeDmg} HP${validStatusDef ? `, +${validStatusDef.label}` : ''}`
        : `+${validStatusDef!.label}`;
    next = appendFeed(next, 'combat', `${actor.name}: ${description} (${effectText} to ${target.name}).`, {
      pills: [effectText, ...(clampedNotes.length ? ['Clamped'] : [])],
    });
  }
  return { state: next, clampedNotes };
}

function advanceTurnPointer(state: GameStateSnapshot): GameStateSnapshot {
  if (!state.combat?.active) return state;
  const len = state.combat.turnOrder.length;
  if (len === 0) return state;

  let nextIdx = state.combat.activeIndex + 1;
  let round = state.combat.round;
  let totalRounds = state.clock.totalRounds;
  if (nextIdx >= len) {
    nextIdx = 0;
    round += 1;
    totalRounds += 1;
  }

  return {
    ...state,
    clock: { ...state.clock, totalRounds },
    combat: { ...state.combat, activeIndex: nextIdx, round },
  };
}

/**
 * Advances combat through AI companion & enemy turns until it is a player's turn
 * (or pendingRoll is created, or combat ends).
 */
export function processCurrentAndSubsequentTurns(
  state: GameStateSnapshot,
  ruleset: Ruleset,
  pack: WorldPack,
  isCurrentAlreadyStarted = false,
): GameStateSnapshot {
  let next = state;
  let firstStep = isCurrentAlreadyStarted;

  for (let guard = 0; guard < 50; guard++) {
    const check = checkCombatOutcome(next, ruleset, pack);
    next = check.state;
    if (check.ended || !next.combat?.active || next.pendingRoll) return next;

    if (!firstStep) {
      next = advanceTurnPointer(next);
    }
    firstStep = false;

    if (!next.combat?.active) return next;
    const activeIdx = next.combat.activeIndex;
    const slot = next.combat.turnOrder[activeIdx];
    if (!slot) return next;
    const actor = getCombatant(next, slot.entityId);
    if (!actor || actor.dead) continue;

    // Reset free movement step at start of this combatant's turn
    if (slot.movedThisTurn) {
      next = {
        ...next,
        combat: {
          ...next.combat,
          turnOrder: next.combat.turnOrder.map((s, i) =>
            i === activeIdx ? { ...s, movedThisTurn: false } : s,
          ),
        },
      };
    }

    // Start-of-turn ticks (cooldowns, DOTs, HOTs, passive MP regen, status durations)
    const tick = tickCombatantStartOfTurn(actor, ruleset, pack);
    next = setCombatant(next, tick.entity);
    for (const logLine of tick.logs) {
      next = appendFeed(next, 'combat', logLine);
      if (logLine.includes('damage.')) {
        const dmgNum = Number(logLine.match(/takes (\d+)/)?.[1] ?? 0);
        const dotEl: CombatVisualElement = logLine.includes('Burning')
          ? 'fire'
          : logLine.includes('Bleeding')
            ? 'bleed'
            : 'acid';
        emitCombatEvent(
          {
            type: 'dot',
            actorId: tick.entity.id,
            actorName: tick.entity.name,
            actorTeam: tick.entity.isEnemy ? 'enemy' : 'party',
            targetIds: [tick.entity.id],
            label: dotEl === 'fire' ? 'BURN' : dotEl === 'bleed' ? 'BLEED' : 'DOT',
            value: dmgNum || undefined,
            element: dotEl,
            summary: logLine,
          },
          next,
        );
      } else if (logLine.includes('recovers +')) {
        const healNum = Number(logLine.match(/\+(\d+)/)?.[1] ?? 0);
        emitCombatEvent(
          {
            type: 'hot',
            actorId: tick.entity.id,
            actorName: tick.entity.name,
            actorTeam: tick.entity.isEnemy ? 'enemy' : 'party',
            targetIds: [tick.entity.id],
            label: 'Renew',
            value: healNum || undefined,
            element: 'heal',
            summary: logLine,
          },
          next,
        );
      }
    }

    const postTickCheck = checkCombatOutcome(next, ruleset, pack);
    next = postTickCheck.state;
    if (postTickCheck.ended || !next.combat?.active) return next;

    if (tick.fellDown || tick.entity.dead) continue;

    // Handle Downed ally Death Saves
    if (tick.entity.downed) {
      const stabilized = tick.entity.deathSaves.successes >= ruleset.diceRules.deathSaveSuccessesNeeded;
      if (stabilized) {
        next = appendFeed(next, 'system', `${tick.entity.name} is stabilized and waits for healing.`);
        continue;
      }
      if (tick.entity.isPlayer && !next.autoRoll) {
        const pending: PendingRollRequest = {
          id: `roll_${next.nextIdCounter}`,
          label: `Death Save (${tick.entity.name})`,
          actorId: tick.entity.id,
          actorName: tick.entity.name,
          formula: '1d20',
          dc: ruleset.diceRules.deathSaveDc,
          critThreshold: 20,
          advantageMode: 'normal',
          optionalModifiers: [],
          purpose: { kind: 'death_save', actorId: tick.entity.id },
        };
        return { ...next, pendingRoll: pending, nextIdCounter: next.nextIdCounter + 1 };
      }
      next = resolveDeathSave(next, tick.entity.id, 'normal', [], ruleset);
      continue;
    }

    // Stunned boss/overwhelming enemy interrupts active telegraph!
    if (tick.skippedByControl) {
      const pendingTele = next.combat?.enemyTelegraphs?.[tick.entity.id];
      if (tick.entity.isEnemy && pendingTele && next.combat) {
        const nextTels = { ...(next.combat.enemyTelegraphs ?? {}) };
        delete nextTels[tick.entity.id];
        const stripped = tick.entity.statuses.filter((s) => s.key !== 'charging');
        const marked = applyStatusEffect({ ...tick.entity, statuses: stripped }, 'marked', 2, undefined, ruleset, pack);
        next = setCombatant({ ...next, combat: { ...next.combat, enemyTelegraphs: nextTels } }, marked.entity);
        next = appendFeed(next, 'combat', `INTERRUPTED! ${tick.entity.name}'s ${pendingTele.skillName} is broken — Marked for 2 turns!`, {
          pills: ['INTERRUPTED!', 'Marked'],
        });
        emitCombatEvent(
          {
            type: 'interrupt',
            actorId: tick.entity.id,
            actorName: tick.entity.name,
            actorTeam: 'enemy',
            targetIds: [tick.entity.id],
            label: 'INTERRUPTED!',
            statusKey: 'marked',
            statusLabel: 'Marked',
            element: 'debuff',
            summary: `${tick.entity.name}'s ${pendingTele.skillName} was INTERRUPTED!`,
          },
          next,
        );
      }
      continue;
    }

    // Player turn: stop and wait for button input!
    if (tick.entity.isPlayer) {
      return next;
    }

    // Companion AI Gambit turn
    if (!tick.entity.isEnemy && next.combat) {
      const allies = next.partyIds
        .map((id) => next.entities[id])
        .filter((e): e is Entity => Boolean(e && !e.dead));
      const decision = evaluateCompanionGambit(tick.entity, allies, next.combat, pack, ruleset);

      if (decision.kind === 'guard') {
        next = applyGuardAction(next, tick.entity.id, ruleset, pack);
      } else if (decision.kind === 'advance') {
        const res = moveOrCloseIn(next, tick.entity.id, 'advance', decision.targetId);
        next = res.state;
        if (!res.moved) {
          next = applyGuardAction(next, tick.entity.id, ruleset, pack);
        }
      } else if (decision.kind === 'skill') {
        next = resolveSkillWithRoll(
          next,
          tick.entity.id,
          decision.skill.id,
          decision.targetId,
          'normal',
          [],
          ruleset,
          pack,
        );
      } else {
        next = resolveBasicAttackWithRoll(
          next,
          tick.entity.id,
          decision.targetId,
          getWeaponRange(tick.entity, pack),
          'normal',
          [],
          ruleset,
          pack,
        );
      }
      continue;
    }

    // Enemy AI turn (6 archetypes + Phase 2 shift + Telegraph/Interrupt + Move+Action)
    if (tick.entity.isEnemy && next.combat) {
      let currentEnemy = getCombatant(next, tick.entity.id);
      if (!currentEnemy || currentEnemy.dead) continue;

      // Phase 2 Shift once at <=50% HP for boss / overwhelming enemies
      if (shouldTriggerPhaseShift(currentEnemy, next.combat)) {
        const debuffIdx = currentEnemy.statuses.findIndex((st) => {
          const def = getStatusDef(ruleset, st.key);
          return def?.kind === 'debuff' || def?.kind === 'dot';
        });
        const cleansedStatuses =
          debuffIdx >= 0
            ? currentEnemy.statuses.filter((_, i) => i !== debuffIdx)
            : currentEnemy.statuses;
        const shifted = applyStatusEffect(
          { ...currentEnemy, statuses: cleansedStatuses },
          'empowered',
          2,
          currentEnemy.id,
          ruleset,
          pack,
        );
        currentEnemy = shifted.entity;
        next = setCombatant(
          {
            ...next,
            combat: {
              ...next.combat,
              enemyPhaseShifted: { ...(next.combat.enemyPhaseShifted ?? {}), [currentEnemy.id]: true },
            },
          },
          currentEnemy,
        );
        next = appendFeed(
          next,
          'combat',
          `PHASE 2 — ${currentEnemy.name} surges with renewed fury (Empowered)!`,
          { pills: ['PHASE 2', 'Empowered'] },
        );
        emitCombatEvent(
          {
            type: 'phase_shift',
            actorId: currentEnemy.id,
            actorName: currentEnemy.name,
            actorTeam: 'enemy',
            targetIds: [currentEnemy.id],
            label: 'PHASE 2',
            statusKey: 'empowered',
            statusLabel: 'Empowered',
            element: currentEnemy.element ?? 'fire',
            summary: `PHASE 2: ${currentEnemy.name} unleashes its true power!`,
          },
          next,
        );
      }

      // Allow up to 1 free move step + 1 action per enemy turn
      for (let step = 0; step < 2; step++) {
        currentEnemy = getCombatant(next, tick.entity.id);
        if (!currentEnemy || currentEnemy.dead || !next.combat?.active) break;

        const threatTarget = getHighestThreatTarget(next, currentEnemy, ruleset);
        if (!threatTarget) break;

        const decision = evaluateEnemyTurn({
          state: next,
          enemy: currentEnemy,
          combat: next.combat,
          ruleset,
          pack,
          threatTarget,
          weaponRange: getWeaponRange(currentEnemy, pack),
        });

        if (decision.kind === 'move') {
          const res = moveOrCloseIn(next, currentEnemy.id, decision.direction, decision.targetId);
          next = res.state;
          if (!res.moved) {
            next = applyGuardAction(next, currentEnemy.id, ruleset, pack);
            break;
          }
          continue; // Free step used; now take action!
        }

        if (decision.kind === 'interrupt_telegraph') {
          const nextTels = { ...(next.combat.enemyTelegraphs ?? {}) };
          delete nextTels[currentEnemy.id];
          const stripped = currentEnemy.statuses.filter((s) => s.key !== 'charging');
          const marked = applyStatusEffect({ ...currentEnemy, statuses: stripped }, 'marked', 2, undefined, ruleset, pack);
          next = setCombatant({ ...next, combat: { ...next.combat, enemyTelegraphs: nextTels } }, marked.entity);
          next = appendFeed(next, 'combat', `INTERRUPTED! ${currentEnemy.name}'s ${decision.skillName} falters!`, {
            pills: ['INTERRUPTED!', 'Marked'],
          });
          emitCombatEvent(
            {
              type: 'interrupt',
              actorId: currentEnemy.id,
              actorName: currentEnemy.name,
              actorTeam: 'enemy',
              targetIds: [currentEnemy.id],
              label: 'INTERRUPTED!',
              element: 'debuff',
              summary: `${currentEnemy.name}'s ${decision.skillName} was interrupted!`,
            },
            next,
          );
          break;
        }

        if (decision.kind === 'start_telegraph') {
          const charged = applyStatusEffect(currentEnemy, 'charging', 2, currentEnemy.id, ruleset, pack);
          next = setCombatant(
            {
              ...next,
              combat: {
                ...next.combat,
                enemyTelegraphs: {
                  ...(next.combat.enemyTelegraphs ?? {}),
                  [currentEnemy.id]: decision.telegraph,
                },
              },
            },
            charged.entity,
          );
          next = appendFeed(
            next,
            'warning',
            `⚠ ${currentEnemy.name} is charging ${decision.telegraph.skillName}! Stun to interrupt!`,
            { pills: ['CHARGING', decision.telegraph.skillName] },
          );
          emitCombatEvent(
            {
              type: 'telegraph',
              actorId: currentEnemy.id,
              actorName: currentEnemy.name,
              actorTeam: 'enemy',
              targetIds: [currentEnemy.id],
              label: `CHARGING: ${decision.telegraph.skillName}`,
              statusKey: 'charging',
              statusLabel: 'Charging',
              element: decision.telegraph.element,
              summary: `CHARGING: ${decision.telegraph.skillName}!`,
            },
            next,
          );
          break;
        }

        if (decision.kind === 'fire_telegraph') {
          const nextTels = { ...(next.combat.enemyTelegraphs ?? {}) };
          delete nextTels[currentEnemy.id];
          const stripped = recalculateEntityDerived(
            { ...currentEnemy, statuses: currentEnemy.statuses.filter((s) => s.key !== 'charging') },
            ruleset,
            pack,
          );
          next = setCombatant({ ...next, combat: { ...next.combat, enemyTelegraphs: nextTels } }, stripped);
          next = resolveSkillWithRoll(
            next,
            currentEnemy.id,
            decision.skill.id,
            decision.targetId,
            'normal',
            [],
            ruleset,
            pack,
          );
          break;
        }

        if (decision.kind === 'skill') {
          next = resolveSkillWithRoll(
            next,
            currentEnemy.id,
            decision.skill.id,
            decision.targetId,
            'normal',
            [],
            ruleset,
            pack,
          );
          break;
        }

        if (decision.kind === 'guard') {
          next = applyGuardAction(next, currentEnemy.id, ruleset, pack);
          break;
        }

        if (decision.kind === 'attack') {
          next = resolveBasicAttackWithRoll(
            next,
            currentEnemy.id,
            decision.targetId,
            getWeaponRange(currentEnemy, pack),
            'normal',
            [],
            ruleset,
            pack,
          );
          break;
        }

        break;
      }
    }
  }

  return next;
}

export function requestPlayerRollOrExecute(
  state: GameStateSnapshot,
  request: Omit<PendingRollRequest, 'id' | 'optionalModifiers' | 'critThreshold'> & {
    actor: Entity;
  },
  ruleset: Ruleset,
  pack: WorldPack,
): GameStateSnapshot {
  const { actor, ...rest } = request;
  const critThreshold = actor.derived.crit_threshold ?? ruleset.diceRules.baseCritThreshold;
  const optionalModifiers = buildOptionalModifiers(actor, ruleset);

  if (state.autoRoll) {
    const autoExtras = optionalModifiers.filter((m) => m.enabled).map((m) => m.expression);
    return executePendingRollPurpose(
      state,
      { ...rest, id: `auto_${state.nextIdCounter}`, critThreshold, optionalModifiers },
      rest.advantageMode,
      autoExtras,
      ruleset,
      pack,
    );
  }

  return {
    ...state,
    pendingRoll: {
      ...rest,
      id: `roll_${state.nextIdCounter}`,
      critThreshold,
      optionalModifiers,
    },
    nextIdCounter: state.nextIdCounter + 1,
  };
}

export function executePendingRollPurpose(
  state: GameStateSnapshot,
  pending: PendingRollRequest,
  advantageMode: AdvantageMode,
  extraExpressions: string[],
  ruleset: Ruleset,
  pack: WorldPack,
): GameStateSnapshot {
  let next: GameStateSnapshot = { ...state, pendingRoll: null };
  const p = pending.purpose;

  if (p.kind === 'player_attack') {
    next = resolveBasicAttackWithRoll(
      next,
      p.actorId,
      p.targetId,
      p.weaponRange,
      advantageMode,
      extraExpressions,
      ruleset,
      pack,
    );
    return processCurrentAndSubsequentTurns(next, ruleset, pack);
  }

  if (p.kind === 'player_skill') {
    next = resolveSkillWithRoll(
      next,
      p.actorId,
      p.skillId,
      p.targetId,
      advantageMode,
      extraExpressions,
      ruleset,
      pack,
    );
    return processCurrentAndSubsequentTurns(next, ruleset, pack);
  }

  if (p.kind === 'flee') {
    next = resolveFleeAttempt(next, p.actorId, advantageMode, extraExpressions, false);
    if (next.combat?.active) {
      return processCurrentAndSubsequentTurns(next, ruleset, pack);
    }
    return next;
  }

  if (p.kind === 'death_save') {
    next = resolveDeathSave(next, p.actorId, advantageMode, extraExpressions, ruleset);
    return processCurrentAndSubsequentTurns(next, ruleset, pack);
  }

  if (p.kind === 'llm_check') {
    const roll = rollDice(next.rngSeed, pending.formula, {
      dc: pending.dc,
      advantageMode,
      extraExpressions,
      critThreshold: pending.critThreshold,
    });
    next = { ...next, rngSeed: roll.seed };
    const statusPill =
      pending.dc !== undefined ? (roll.result.passed ? 'Passed ✓' : 'Failed ✕') : 'Rolled';
    next = appendFeed(next, 'dice', `${p.label}: ${roll.result.summary}`, {
      pills: [statusPill],
    });
    return next;
  }

  if (p.kind === 'gather') {
    const node = findWorldNode(pack, next, p.nodeId);
    const roll = rollDice(next.rngSeed, pending.formula, {
      dc: pending.dc,
      advantageMode,
      extraExpressions,
    });
    next = { ...next, rngSeed: roll.seed };
    next = appendFeed(next, 'dice', `Forage check in ${node?.name ?? p.nodeId}: ${roll.result.summary}`, {
      pills: [roll.result.passed ? 'Found!' : 'Slim Pickings'],
    });
    if (node?.gatherTableId) {
      const table = pack.lootTables.find((t) => t.id === node.gatherTableId);
      if (table) {
        const loot = rollLootTable(next.rngSeed, table);
        next = {
          ...next,
          rngSeed: loot.seed,
          nodeGatherReadyDay: { ...next.nodeGatherReadyDay, [node.id]: next.clock.day + 1 },
        };
        const bonus = roll.result.passed ? 1 : 0;
        let nextInv = next.inventory;
        let nextBounties = next.bounties;
        const pills: string[] = [];
        const qMsgs: string[] = [];

        if (loot.gold + bonus > 0 && loot.gold > 0) {
          next = { ...next, currencies: { ...next.currencies, gold: (next.currencies.gold ?? 0) + loot.gold } };
          pills.push(`+${loot.gold}g`);
        }

        for (const entry of loot.items) {
          const finalQty = entry.qty + (entry.itemId === 'item_herb_sprig' ? bonus : 0);
          nextInv = addItemToInventory(nextInv, entry.itemId, finalQty, pack);
          const item = getItemDef(pack, entry.itemId);
          pills.push(`+${finalQty} ${item?.name ?? entry.itemId}`);
          const hook = applyQuestEventHook(nextBounties, 'onItemLooted', entry.itemId, finalQty);
          nextBounties = hook.bounties;
          qMsgs.push(...hook.updates);
        }

        next = { ...next, inventory: nextInv, bounties: nextBounties };
        next = appendFeed(next, 'loot', `Gathered supplies from ${node.name}.`, { pills });
        for (const qm of qMsgs) {
          next = appendFeed(next, 'quest', qm, { pills: ['Quest Updated'] });
        }
      }
    }
    return next;
  }

  return next;
}
