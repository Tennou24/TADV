import { describe, expect, it } from 'vitest';
import rawRuleset from '../data/mmorpg-ruleset.json';
import rawWorldPack from '../data/mmorpg-world-pack.json';
import { createInitialGameState, dispatchGameAction } from '../engine';
import { WorldPack, WorldPackSchema } from '../types/game';
import { Ruleset, RulesetSchema } from '../types/ruleset';

const ruleset: Ruleset = RulesetSchema.parse(rawRuleset);
const pack: WorldPack = WorldPackSchema.parse(rawWorldPack) as WorldPack;

describe('end-to-end offline game flow', () => {
  it('supports Tap-to-Roll pause/resume, full combat victory, Undo Last, and bounty turn-in', () => {
    let state = createInitialGameState(ruleset, pack, { seed: 2026 });

    // Travel to Guild Hall and accept Slime Cull
    state = dispatchGameAction(state, { type: 'TRAVEL', toNodeId: 'node_guild_hall' }, ruleset, pack);
    expect(state.currentNodeId).toBe('node_guild_hall');
    const slimeBounty = state.bounties.find((q) => q.templateId === 'bt_slime_cull')!;
    state = dispatchGameAction(state, { type: 'ACCEPT_BOUNTY', questId: slimeBounty.id }, ruleset, pack);

    // Verify 1-turn Undo Last works cleanly
    const beforeTravel = state.currentNodeId;
    state = dispatchGameAction(state, { type: 'TRAVEL', toNodeId: 'node_town_square' }, ruleset, pack);
    expect(state.currentNodeId).toBe('node_town_square');
    state = dispatchGameAction(state, { type: 'UNDO_LAST' }, ruleset, pack);
    expect(state.currentNodeId).toBe(beforeTravel);
    expect(state.previousState).toBeNull(); // Strictly 1-turn backup

    // Head to Sunlit Meadows and start a 2-slime encounter
    state = dispatchGameAction(state, { type: 'TRAVEL', toNodeId: 'node_town_square' }, ruleset, pack);
    state = dispatchGameAction(state, { type: 'TRAVEL', toNodeId: 'node_field' }, ruleset, pack);
    state = dispatchGameAction(state, { type: 'START_ENCOUNTER', mobIds: ['mob_moss_slime', 'mob_moss_slime'] }, ruleset, pack);
    expect(state.combat?.active).toBe(true);

    // Verify Tap-to-Roll pauses on player attack
    const firstTarget = Object.keys(state.combat!.enemies)[0];
    state = dispatchGameAction(state, { type: 'COMBAT_ATTACK', targetId: firstTarget }, ruleset, pack);
    expect(state.pendingRoll).not.toBeNull();
    state = dispatchGameAction(
      state,
      { type: 'RESOLVE_PENDING_ROLL', advantageMode: 'advantage', enabledModifierIds: ['mod_focus'] },
      ruleset,
      pack,
    );
    expect(state.pendingRoll).toBeNull();

    // Finish fight cleanly with Auto-Roll ON
    state = dispatchGameAction(state, { type: 'SET_AUTO_ROLL', enabled: true }, ruleset, pack);
    for (let i = 0; i < 20 && state.combat?.active; i++) {
      const target = Object.values(state.combat.enemies).find((e) => !e.dead);
      if (!target) break;
      state = dispatchGameAction(state, { type: 'COMBAT_ATTACK', targetId: target.id }, ruleset, pack);
    }

    expect(state.combat).toBeNull();
    expect(state.bounties.find((q) => q.templateId === 'bt_slime_cull')?.status).toBe('completed');

    // Return to Guild Hall & turn in bounty
    state = dispatchGameAction(state, { type: 'TRAVEL', toNodeId: 'node_town_square' }, ruleset, pack);
    state = dispatchGameAction(state, { type: 'TRAVEL', toNodeId: 'node_guild_hall' }, ruleset, pack);
    const goldBefore = state.currencies.gold;
    state = dispatchGameAction(state, { type: 'TURN_IN_BOUNTY', questId: slimeBounty.id }, ruleset, pack);
    expect(state.currencies.gold).toBe(goldBefore + 45);
    expect(state.bounties.find((q) => q.templateId === 'bt_slime_cull')?.status).toBe('turned_in');
  });
});
