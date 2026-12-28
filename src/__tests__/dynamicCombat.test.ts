import { describe, expect, it } from 'vitest';
import rawRuleset from '../data/mmorpg-ruleset.json';
import rawWorldPack from '../data/mmorpg-world-pack.json';
import {
  createCustomWorldState,
  createEmptyWorldDraft,
  createSandboxWorldPack,
} from '../data/sandboxWorld';
import {
  addEnemiesToEncounter,
  applyGuardAction,
  beginAnimEventCapture,
  createInitialGameState,
  dispatchGameAction,
  dispatchGameActionWithEvents,
  endAnimEventCapture,
  endCombatEarly,
  evaluateEnemyTurn,
  processCurrentAndSubsequentTurns,
  repairAndValidateTurnEnvelope,
  resolveSkillWithRoll,
  startEncounter,
  stripPrevious,
} from '../engine';
import { WorldPack, WorldPackSchema } from '../types/game';
import { Ruleset, RulesetSchema } from '../types/ruleset';

const ruleset: Ruleset = RulesetSchema.parse(rawRuleset);
const oakhavenPack: WorldPack = WorldPackSchema.parse(rawWorldPack) as WorldPack;

function makeSandboxState() {
  const draft = createEmptyWorldDraft();
  draft.worldName = 'Ironreach';
  draft.genre = 'Dark Fantasy';
  draft.protagonist.name = 'Kael';
  draft.protagonist.role = 'DPS';
  draft.people = [
    {
      id: 'p1',
      name: 'Bram',
      kind: 'companion',
      role: 'Tank',
      blurb: 'Shieldbearer',
      voice: 'Gruff',
      never: 'Never flees',
      samples: 'Hold fast.',
    },
    {
      id: 'p2',
      name: 'Lyra',
      kind: 'companion',
      role: 'Healer',
      blurb: 'Field medic',
      voice: 'Calm',
      never: 'Never mocks pain',
      samples: 'Stay still.',
    },
    {
      id: 'p3',
      name: 'Warden Sol',
      kind: 'npc',
      role: 'NPC',
      blurb: 'Veteran knight captain',
      voice: 'Direct',
      never: 'Never breaks oath',
      samples: 'Draw steel.',
    },
  ];
  const state = createCustomWorldState(draft, ruleset, { campaignId: 'test_dyn_1', seed: 101 });
  const pack = createSandboxWorldPack(state);
  return { state, pack };
}

describe('Phase 1 — Dynamic combat, AI, outlier scaling, and combat bug regressions', () => {
  it('starts dynamic encounters in Sandbox where pack.mobs === [] and awards fallback gold/XP', () => {
    const { state, pack } = makeSandboxState();
    expect(pack.mobs).toEqual([]);

    const { state: started, events } = dispatchGameActionWithEvents(
      { ...state, autoRoll: true },
      {
        type: 'START_ENCOUNTER',
        encounterLabel: 'Back Alley Ambush',
        enemies: [
          { name: 'Dockside Bruiser', count: 2, archetype: 'bruiser', threat: 'minion' },
        ],
      },
      ruleset,
      pack,
    );

    expect(started.combat?.active).toBe(true);
    expect(Object.keys(started.combat!.enemies).length).toBe(2);
    expect(events.some((e) => e.type === 'encounter_start')).toBe(true);

    // Defeat all enemies via auto-attack / kill simulation
    let cur = stripPrevious(started);
    const goldBefore = cur.currencies.gold;
    const deadEnemies = Object.fromEntries(
      Object.entries(cur.combat!.enemies).map(([id, e]) => [id, { ...e, dead: true, pools: { ...e.pools, hp: 0 } }]),
    );
    cur = { ...cur, combat: { ...cur.combat!, enemies: deadEnemies } };
    cur = processCurrentAndSubsequentTurns(cur, ruleset, pack, true);
    expect(cur.combat).toBeNull();
    expect(cur.currencies.gold).toBeGreaterThan(goldBefore);
    expect(cur.lastBattleReport?.outcome).toBe('victory');
    expect(cur.lastBattleReport?.xpGained).toBeGreaterThan(0);
    expect(cur.lastBattleReport?.goldGained).toBeGreaterThan(0);
  });

  it('synthesizes unknown mobIds into standard dynamic enemies instead of spawning 0 enemies', () => {
    const { state, pack } = makeSandboxState();
    const started = startEncounter(stripPrevious(state), ruleset, pack, ['alley_thug']);
    expect(started.combat?.active).toBe(true);
    const spawned = Object.values(started.combat!.enemies);
    expect(spawned.length).toBe(1);
    expect(spawned[0].name).toBe('Alley Thug');
    expect(spawned[0].threatTier).toBe('standard');
  });

  it('handles outlier threat tiers, levelHint clamping, and known NPC promotion', () => {
    const { state, pack } = makeSandboxState();
    const started = startEncounter(
      stripPrevious(state),
      ruleset,
      pack,
      undefined,
      {
        encounterLabel: 'Sparring Duel',
        stakes: 'non_lethal',
        enemies: [
          {
            name: 'Warden Sol',
            archetype: 'tank',
            threat: 'overwhelming',
            levelHint: 99,
            count: 3, // should clamp to 1!
            signatureMove: 'Iron Judgment',
          },
        ],
      },
    );
    const foes = Object.values(started.combat!.enemies);
    expect(foes.length).toBe(1); // boss/overwhelming capped at 1
    expect(foes[0].name).toBe('Warden Sol');
    expect(foes[0].blurb).toContain('Veteran knight captain');
    expect(foes[0].level).toBe(20); // clamped max(P+12, 20) for P=1
    expect(Object.values(started.combat!.battleSkills ?? {}).some((s) => s.name === 'Iron Judgment')).toBe(true);

    // Non-lethal party wipe yields at 1 HP instead of hard defeat
    const wipedEntities = Object.fromEntries(
      Object.entries(started.entities).map(([id, ent]) => [
        id,
        started.partyIds.includes(id) ? { ...ent, downed: true, pools: { ...ent.pools, hp: 0 } } : ent,
      ]),
    );
    const afterWipe = processCurrentAndSubsequentTurns(
      { ...started, entities: wipedEntities },
      ruleset,
      pack,
      true,
    );
    expect(afterWipe.combat).toBeNull();
    expect(afterWipe.lastBattleReport?.outcome).toBe('yielded');
    for (const pid of afterWipe.partyIds) {
      expect(afterWipe.entities[pid].downed).toBe(false);
      expect(afterWipe.entities[pid].pools.hp).toBeGreaterThanOrEqual(1);
    }
  });

  it('supports mid-battle add_enemies and end_combat parley ops', () => {
    const { state, pack } = makeSandboxState();
    let cur = startEncounter(stripPrevious(state), ruleset, pack, undefined, {
      enemies: [{ name: 'Raider', archetype: 'bruiser', threat: 'standard' }],
    });
    expect(Object.keys(cur.combat!.enemies).length).toBe(1);
    cur = addEnemiesToEncounter(
      cur,
      [{ name: 'Hexer', archetype: 'caster', threat: 'standard' }],
      ruleset,
      pack,
      'Flanking!',
    );
    expect(Object.keys(cur.combat!.enemies).length).toBe(2);
    cur = endCombatEarly(cur, 'parley', 'Both sides lower their weapons.', pack);
    expect(cur.combat).toBeNull();
    expect(cur.lastBattleReport?.outcome).toBe('parley');
  });

  it('prevents healing enemies with single_ally and fixes enemy all_allies heal targeting', () => {
    const { state, pack } = makeSandboxState();
    let cur = startEncounter(stripPrevious(state), ruleset, pack, undefined, {
      enemies: [
        { name: 'Bandit A', archetype: 'bruiser', threat: 'standard' },
        { name: 'Bandit Medic', archetype: 'support', threat: 'standard' },
      ],
    });
    const enemyIds = Object.keys(cur.combat!.enemies);
    const enemyA = cur.combat!.enemies[enemyIds[0]];
    const enemyB = cur.combat!.enemies[enemyIds[1]];

    // Player tries casting single_ally Quick Mend ON an enemy -> rejected, enemy HP unchanged!
    const hurtEnemyA = { ...enemyA, pools: { ...enemyA.pools, hp: 5 } };
    cur = { ...cur, combat: { ...cur.combat!, enemies: { ...cur.combat!.enemies, [enemyA.id]: hurtEnemyA } } };
    const afterBadHeal = resolveSkillWithRoll(cur, 'pc_protagonist', 'skill_mend', enemyA.id, 'normal', [], ruleset, pack);
    expect(afterBadHeal.combat!.enemies[enemyA.id].pools.hp).toBe(5);

    // Enemy casts all_allies heal -> heals ENEMIES, NOT player party!
    const hurtPlayer = { ...cur.entities.pc_protagonist, pools: { ...cur.entities.pc_protagonist.pools, hp: 10 } };
    const enemyAllHealSkill = {
      id: 'es_test_group_heal',
      name: 'Bandit Rally',
      description: 'Heals all allies.',
      mpCost: 0,
      cooldown: 1,
      range: 'AnyAlly' as const,
      targetType: 'all_allies' as const,
      powerStat: 'mag' as const,
      healBase: 12,
      tag: 'heal' as const,
    };
    cur = {
      ...cur,
      entities: { ...cur.entities, pc_protagonist: hurtPlayer },
      combat: {
        ...cur.combat!,
        battleSkills: { ...(cur.combat!.battleSkills ?? {}), es_test_group_heal: enemyAllHealSkill },
      },
    };
    const afterEnemyHeal = resolveSkillWithRoll(cur, enemyB.id, 'es_test_group_heal', enemyB.id, 'normal', [], ruleset, pack);
    expect(afterEnemyHeal.entities.pc_protagonist.pools.hp).toBe(10); // player NOT healed!
    expect(afterEnemyHeal.combat!.enemies[enemyA.id].pools.hp).toBeGreaterThan(5); // enemy ally WAS healed!
  });

  it('supports self-heal & cleanse on targetType === self skills', () => {
    const { state, pack } = makeSandboxState();
    let cur = startEncounter(stripPrevious(state), ruleset, pack, undefined, {
      enemies: [{ name: 'Slime', archetype: 'beast', threat: 'standard' }],
    });
    const selfHealSkill = {
      id: 'skill_second_wind',
      name: 'Second Wind',
      description: 'Heal self and cleanse poison.',
      mpCost: 4,
      cooldown: 2,
      range: 'Self' as const,
      targetType: 'self' as const,
      powerStat: 'none' as const,
      healBase: 20,
      cleanseStatuses: ['poisoned'],
      tag: 'heal' as const,
    };
    cur = {
      ...cur,
      entities: {
        ...cur.entities,
        pc_protagonist: {
          ...cur.entities.pc_protagonist,
          pools: { hp: 10, mp: 30 },
          statuses: [{ key: 'poisoned', label: 'Poisoned', remaining: 2, tickType: 'round' }],
        },
      },
      combat: {
        ...cur.combat!,
        battleSkills: { ...(cur.combat!.battleSkills ?? {}), skill_second_wind: selfHealSkill },
      },
    };
    const after = resolveSkillWithRoll(cur, 'pc_protagonist', 'skill_second_wind', 'pc_protagonist', 'normal', [], ruleset, pack);
    expect(after.entities.pc_protagonist.pools.hp).toBe(30);
    expect(after.entities.pc_protagonist.statuses.some((s) => s.key === 'poisoned')).toBe(false);
  });

  it('enemy AI respects MP & silenced, retreats as caster, and skirmisher targets lowest HP', () => {
    const { state, pack } = makeSandboxState();
    const cur = startEncounter(stripPrevious(state), ruleset, pack, undefined, {
      enemies: [
        { name: 'Pyromancer', archetype: 'caster', threat: 'standard', band: 'Melee' },
        { name: 'Cutthroat', archetype: 'skirmisher', threat: 'standard', band: 'Close' },
      ],
    });
    const [casterId, skirmId] = Object.keys(cur.combat!.enemies);
    const meleeOrder = cur.combat!.turnOrder.map((s) =>
      s.entityId === casterId ? { ...s, band: 'Melee' as const, movedThisTurn: false } : s,
    );
    const meleeCombat = { ...cur.combat!, turnOrder: meleeOrder };
    const caster = { ...meleeCombat.enemies[casterId], pools: { ...meleeCombat.enemies[casterId].pools, mp: 0 } };
    const casterDec = evaluateEnemyTurn({
      state: { ...cur, combat: meleeCombat },
      enemy: caster,
      combat: meleeCombat,
      ruleset,
      pack,
      weaponRange: 'Melee',
    });
    expect(casterDec).toEqual({ kind: 'move', direction: 'retreat' });

    // Caster at Far with 0 MP uses basic attack instead of MP skill
    const farTurnOrder = cur.combat!.turnOrder.map((s) => (s.entityId === casterId ? { ...s, band: 'Far' as const } : s));
    const farDec = evaluateEnemyTurn({
      state: { ...cur, combat: { ...cur.combat!, turnOrder: farTurnOrder } },
      enemy: caster,
      combat: { ...cur.combat!, turnOrder: farTurnOrder },
      ruleset,
      pack,
      weaponRange: 'Far',
    });
    expect(farDec.kind).toBe('attack');

    // Silenced enemy cannot cast MP skills even with full MP
    const silencedCaster = {
      ...cur.combat!.enemies[casterId],
      statuses: [{ key: 'silenced', label: 'Silenced', remaining: 2, tickType: 'round' as const }],
    };
    const silDec = evaluateEnemyTurn({
      state: { ...cur, combat: { ...cur.combat!, turnOrder: farTurnOrder } },
      enemy: silencedCaster,
      combat: { ...cur.combat!, turnOrder: farTurnOrder },
      ruleset,
      pack,
      weaponRange: 'Far',
    });
    expect(silDec.kind).toBe('attack');

    // Skirmisher picks lowest-HP party member
    const lowAllyId = cur.partyIds[cur.partyIds.length - 1];
    const modEntities = {
      ...cur.entities,
      [lowAllyId]: { ...cur.entities[lowAllyId], pools: { ...cur.entities[lowAllyId].pools, hp: 3 } },
    };
    const skirm = cur.combat!.enemies[skirmId];
    const skirmDec = evaluateEnemyTurn({
      state: { ...cur, entities: modEntities },
      enemy: skirm,
      combat: cur.combat!,
      ruleset,
      pack,
      weaponRange: 'Close',
    });
    expect(skirmDec.kind === 'skill' || skirmDec.kind === 'attack').toBe(true);
    if (skirmDec.kind === 'skill' || skirmDec.kind === 'attack') {
      expect(skirmDec.targetId).toBe(lowAllyId);
    }
  });

  it('triggers boss Phase 2 at <=50% HP and interrupts charging telegraphs when stunned', () => {
    const { state, pack } = makeSandboxState();
    let cur = startEncounter(stripPrevious(state), ruleset, pack, undefined, {
      enemies: [{ name: 'Ash Drake', archetype: 'bruiser', threat: 'boss', signatureMove: 'Inferno Breath' }],
    });
    const bossId = Object.keys(cur.combat!.enemies)[0];
    const boss = cur.combat!.enemies[bossId];
    const halfHpBoss = {
      ...boss,
      pools: { ...boss.pools, hp: Math.floor((boss.derived.max_hp ?? 100) * 0.4) },
      statuses: [
        { key: 'poisoned', label: 'Poisoned', remaining: 2, tickType: 'round' as const },
        { key: 'stunned', label: 'Stunned', remaining: 1, tickType: 'round' as const },
        { key: 'charging', label: 'Charging', remaining: 2, tickType: 'round' as const },
      ],
    };
    const bossIdx = cur.combat!.turnOrder.findIndex((s) => s.entityId === bossId);
    cur = {
      ...cur,
      combat: {
        ...cur.combat!,
        round: 2,
        activeIndex: bossIdx,
        enemies: { [bossId]: halfHpBoss },
        enemyTelegraphs: {
          [bossId]: {
            skillId: Object.keys(cur.combat!.battleSkills ?? {})[0],
            skillName: 'Inferno Breath',
            targetId: 'pc_protagonist',
            isAoe: true,
            element: 'fire',
            turnsRemaining: 1,
          },
        },
      },
    };
    beginAnimEventCapture();
    cur = processCurrentAndSubsequentTurns(cur, ruleset, pack, true);
    const events = endAnimEventCapture();
    expect(events.some((e) => e.type === 'interrupt')).toBe(true);
    expect(cur.combat!.enemies[bossId].statuses.some((s) => s.key === 'marked')).toBe(true);
    expect(cur.combat!.enemyTelegraphs?.[bossId]).toBeUndefined();
  });

  it('gives Guard tactical MP recovery and makes first COMBAT_MOVE free per turn', () => {
    const initial = createInitialGameState(ruleset, oakhavenPack, { seed: 42 });
    let cur = startEncounter(
      { ...stripPrevious(initial), currentNodeId: 'node_field', autoRoll: true },
      ruleset,
      oakhavenPack,
      ['mob_moss_slime'],
    );
    const drainedPlayer = { ...cur.entities.pc_rowan, pools: { ...cur.entities.pc_rowan.pools, mp: 0 } };
    cur = { ...cur, entities: { ...cur.entities, pc_rowan: drainedPlayer } };
    const afterGuard = applyGuardAction(cur, 'pc_rowan', ruleset, oakhavenPack);
    expect(afterGuard.entities.pc_rowan.pools.mp).toBeGreaterThanOrEqual(3);

    // Move first time on player turn without losing turn
    const turnIdx = cur.combat!.turnOrder.findIndex((s) => s.entityId === 'pc_rowan');
    cur = { ...cur, combat: { ...cur.combat!, activeIndex: turnIdx } };
    const beforeBand = cur.combat!.turnOrder[turnIdx].band;
    const afterMove = dispatchGameAction(
      { ...cur, previousState: null },
      { type: 'COMBAT_MOVE', direction: beforeBand === 'Melee' ? 'retreat' : 'advance' },
      ruleset,
      oakhavenPack,
    );
    expect(afterMove.combat!.activeIndex).toBe(turnIdx); // STILL player's turn!
    expect(afterMove.combat!.turnOrder[turnIdx].movedThisTurn).toBe(true);
  });

  it('assigns valid sandbox skills and gambits to starting companions', () => {
    const { state, pack } = makeSandboxState();
    const skillIds = new Set(pack.skills.map((s) => s.id));
    for (const cid of state.partyIds) {
      const ent = state.entities[cid];
      for (const sid of ent.skillIds) {
        expect(skillIds.has(sid)).toBe(true);
      }
      if (!ent.isPlayer) {
        expect(ent.gambits.length).toBeGreaterThan(0);
      }
    }
  });

  it('validates dynamic start_encounter, add_enemies, and end_combat LLM ops', () => {
    const parsed = repairAndValidateTurnEnvelope(
      JSON.stringify({
        segments: [{ type: 'narration', text: 'Steel flashes in the alley!' }],
        engine_ops: [
          {
            op: 'start_encounter',
            encounterLabel: 'Alley Clash',
            stakes: 'non_lethal',
            enemies: [{ name: 'Redblade', archetype: 'skirmisher', threat: 'elite', signatureMove: 'Crimson Feint' }],
          },
          { op: 'add_enemies', enemies: [{ name: 'Lookout', archetype: 'caster' }], reason: 'Whistle blown' },
          { op: 'end_combat', outcome: 'parley', summary: 'Stand-down agreed.' },
        ],
        turn_cost: 'action',
      }),
    );
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.envelope.warnings).toEqual([]);
      expect(parsed.envelope.engine_ops.length).toBe(3);
    }
  });
});
