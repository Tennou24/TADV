import { describe, expect, it } from 'vitest';
import rawRuleset from '../data/mmorpg-ruleset.json';
import rawWorldPack from '../data/mmorpg-world-pack.json';
import { createInitialGameState, dispatchGameActionWithEvents } from '../engine';
import { WorldPack, WorldPackSchema } from '../types/game';
import { Ruleset, RulesetSchema } from '../types/ruleset';

const ruleset: Ruleset = RulesetSchema.parse(rawRuleset);
const pack: WorldPack = WorldPackSchema.parse(rawWorldPack) as WorldPack;

describe('combat animation event stream', () => {
  it('emits encounter_start, per-beat actions, and victory snapshot without polluting saved state', () => {
    let res = dispatchGameActionWithEvents(
      createInitialGameState(ruleset, pack, { seed: 2026 }),
      { type: 'TRAVEL', toNodeId: 'node_field' },
      ruleset,
      pack,
    );
    expect(res.events).toHaveLength(0);

    res = dispatchGameActionWithEvents(res.state, { type: 'SET_AUTO_ROLL', enabled: true }, ruleset, pack);
    res = dispatchGameActionWithEvents(
      res.state,
      { type: 'START_ENCOUNTER', mobIds: ['mob_moss_slime'] },
      ruleset,
      pack,
    );
    expect(res.events[0]?.type).toBe('encounter_start');
    expect(res.events[0]?.snapshot.round).toBe(1);
    expect(res.state.previousState).not.toBeNull();

    const collected = [...res.events];
    let state = res.state;
    for (let i = 0; i < 20 && state.combat?.active; i++) {
      const target = Object.values(state.combat.enemies).find((e) => !e.dead);
      if (!target) break;
      const turn = dispatchGameActionWithEvents(
        state,
        { type: 'COMBAT_ATTACK', targetId: target.id },
        ruleset,
        pack,
      );
      state = turn.state;
      collected.push(...turn.events);
    }

    expect(state.combat).toBeNull();
    const victoryEv = collected[collected.length - 1];
    expect(victoryEv?.type).toBe('victory');
    expect(victoryEv?.lootPills?.length).toBeGreaterThan(0);
    // Victory snapshot still holds the fallen enemy IDs so the Battle Stage displays KO portraits
    expect(Object.keys(victoryEv.snapshot.enemyDead)).toContain('mob_moss_slime#1');
    expect(victoryEv.snapshot.enemyDead['mob_moss_slime#1']).toBe(true);
  });
});
