import { describe, expect, it } from 'vitest';
import rawRuleset from '../data/mmorpg-ruleset.json';
import rawWorldPack from '../data/mmorpg-world-pack.json';
import {
  addThreat,
  canReachBand,
  createInitialGameState,
  evaluateCompanionGambit,
  executeBoundedAdHocAction,
  getHighestThreatTarget,
  resolveDeathSave,
  startEncounter,
  stripPrevious,
} from '../engine';
import { WorldPack, WorldPackSchema } from '../types/game';
import { Ruleset, RulesetSchema } from '../types/ruleset';

const ruleset: Ruleset = RulesetSchema.parse(rawRuleset);
const pack: WorldPack = WorldPackSchema.parse(rawWorldPack) as WorldPack;

describe('combat, threat, gambits, and death saves', () => {
  it('validates bundled JSON ruleset and world pack schemas', () => {
    expect(ruleset.attributes.length).toBeGreaterThanOrEqual(5);
    expect(pack.nodes.length).toBe(5);
    expect(pack.mobs.length).toBe(3);
  });

  it('computes range band reach symmetrically', () => {
    expect(canReachBand('Melee', 'Melee', 'Melee')).toBe(true);
    expect(canReachBand('Melee', 'Melee', 'Close')).toBe(false);
    expect(canReachBand('Close', 'Melee', 'Close')).toBe(true);
    expect(canReachBand('Far', 'Far', 'Melee')).toBe(true);
  });

  it('honors taunted status override over higher threat', () => {
    const initial = createInitialGameState(ruleset, pack, { seed: 42 });
    const started = startEncounter(
      { ...stripPrevious(initial), currentNodeId: 'node_field', autoRoll: true },
      ruleset,
      pack,
      ['mob_moss_slime'],
    );
    expect(started.combat?.active).toBe(true);
    const enemy = Object.values(started.combat!.enemies)[0];

    // Rowan gets massive threat
    let threatCombat = addThreat(started.combat!, enemy.id, 'pc_rowan', 500);
    let stateWithThreat = { ...started, combat: threatCombat };
    expect(getHighestThreatTarget(stateWithThreat, enemy)?.id).toBe('pc_rowan');

    // Taunting by Garrick forces enemy to target Garrick despite lower threat
    const tauntedEnemy = {
      ...enemy,
      statuses: [{ key: 'taunted', label: 'Taunted', remaining: 2, tickType: 'round' as const, sourceId: 'npc_garrick' }],
    };
    stateWithThreat = {
      ...stateWithThreat,
      combat: {
        ...stateWithThreat.combat!,
        enemies: { ...stateWithThreat.combat!.enemies, [enemy.id]: tauntedEnemy },
      },
    };
    expect(getHighestThreatTarget(stateWithThreat, tauntedEnemy)?.id).toBe('npc_garrick');
  });

  it('executes Tank and Healer AI Combat Gambits deterministically', () => {
    const base = stripPrevious(createInitialGameState(ruleset, pack, { seed: 77 }));
    const combatState = startEncounter({ ...base, currentNodeId: 'node_field', autoRoll: true }, ruleset, pack, ['mob_moss_slime']);
    expect(combatState.combat).not.toBeNull();

    // Case 1: Player downed -> Mira chooses Mend to revive player
    const downedRowan = { ...combatState.entities.pc_rowan, downed: true, pools: { ...combatState.entities.pc_rowan.pools, hp: 0 } };
    const alliesWithDowned = [downedRowan, combatState.entities.npc_garrick, combatState.entities.npc_mira];
    const miraChoice = evaluateCompanionGambit(combatState.entities.npc_mira, alliesWithDowned, combatState.combat!, pack);
    expect(miraChoice.kind).toBe('skill');
    if (miraChoice.kind === 'skill') {
      expect(miraChoice.skill.id).toBe('skill_mend');
      expect(miraChoice.targetId).toBe('pc_rowan');
    }

    // Case 2: Garrick below 45% HP -> casts Shield Wall
    const hurtGarrick = {
      ...combatState.entities.npc_garrick,
      statuses: [],
      cooldowns: {},
      pools: { ...combatState.entities.npc_garrick.pools, hp: 20 },
    };
    const garrickChoice = evaluateCompanionGambit(hurtGarrick, [combatState.entities.pc_rowan, hurtGarrick, combatState.entities.npc_mira], combatState.combat!, pack);
    expect(garrickChoice.kind).toBe('skill');
    if (garrickChoice.kind === 'skill') {
      expect(garrickChoice.skill.id).toBe('skill_shield_wall');
    }
  });

  it('clamps ad-hoc combat actions to safe ruleset bounds', () => {
    const base = stripPrevious(createInitialGameState(ruleset, pack, { seed: 5 }));
    const started = startEncounter({ ...base, currentNodeId: 'node_field', autoRoll: true }, ruleset, pack, ['mob_cavern_brute']);
    const enemy = Object.values(started.combat!.enemies)[0];
    const res = executeBoundedAdHocAction(
      started,
      'pc_rowan',
      enemy.id,
      999,
      'Drops a crystal chandelier',
      'stunned',
      99,
      ruleset,
      pack,
    );
    expect(res.clampedNotes.length).toBeGreaterThanOrEqual(2);
    expect(res.state.combat!.enemies[enemy.id].pools.hp).toBeGreaterThan(0);
    const stunned = res.state.combat!.enemies[enemy.id].statuses.find((s) => s.key === 'stunned');
    expect(stunned?.remaining).toBe(ruleset.safetyBounds.maxAdHocStatusDuration);
  });

  it('tracks death saves cleanly when downed', () => {
    const base = stripPrevious(createInitialGameState(ruleset, pack, { seed: 100 }));
    const downedState = {
      ...base,
      entities: {
        ...base.entities,
        pc_rowan: {
          ...base.entities.pc_rowan,
          downed: true,
          pools: { ...base.entities.pc_rowan.pools, hp: 0 },
          statuses: [{ key: 'downed', label: 'Downed', remaining: 99, tickType: 'round' as const }],
        },
      },
    };
    const after = resolveDeathSave(downedState, 'pc_rowan', 'normal', [], ruleset);
    const r = after.entities.pc_rowan;
    const progressed =
      r.deathSaves.successes > 0 || r.deathSaves.failures > 0 || !r.downed;
    expect(progressed).toBe(true);
  });
});
