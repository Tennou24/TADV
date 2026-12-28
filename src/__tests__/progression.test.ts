import { describe, expect, it } from 'vitest';
import rawRuleset from '../data/mmorpg-ruleset.json';
import rawWorldPack from '../data/mmorpg-world-pack.json';
import {
  allocateStatPoints,
  createInitialGameState,
  dispatchGameAction,
  getXpToNextLevel,
  grantXp,
} from '../engine';
import { WorldPack, WorldPackSchema } from '../types/game';
import { Ruleset, RulesetSchema } from '../types/ruleset';

const ruleset: Ruleset = RulesetSchema.parse(rawRuleset);
const pack: WorldPack = WorldPackSchema.parse(rawWorldPack) as WorldPack;

describe('Phase 2 — Level-up progression and interactive stat allocation', () => {
  it('awards +3 unspentStatPoints and +1/+2 unspentSkillPoints without spending player points automatically', () => {
    const state = createInitialGameState(ruleset, pack, { seed: 10 });
    const player = state.entities.pc_rowan;
    expect(player.unspentSkillPoints).toBe(1);
    expect(player.unspentStatPoints).toBe(0);

    // Grant enough XP to jump Lv 1 -> Lv 5 (4 level-ups, hitting Lv 5 bonus +2 SP!)
    let totalXpNeeded = 0;
    for (let lv = 1; lv < 5; lv++) totalXpNeeded += getXpToNextLevel(lv, ruleset);
    const res = grantXp(player, totalXpNeeded, ruleset, pack);

    expect(res.leveledUp).toBe(true);
    expect(res.entity.level).toBe(5);
    expect(res.statPointsGained).toBe(12); // 4 * 3
    expect(res.skillPointsGained).toBe(5); // +1(Lv2) +1(Lv3) +1(Lv4) +2(Lv5)
    expect(res.entity.unspentStatPoints).toBe(12);
    expect(res.entity.unspentSkillPoints).toBe(6); // starting 1 + 5
    // Player base attributes MUST remain untouched until player spends them
    expect(res.entity.baseAttributes).toEqual(player.baseAttributes);
  });

  it('validates bounds in ALLOCATE_STAT_POINTS and recalculates derived stats', () => {
    const state = createInitialGameState(ruleset, pack, { seed: 11 });
    const leveled = grantXp(state.entities.pc_rowan, getXpToNextLevel(1, ruleset), ruleset, pack).entity;
    const withLeveled = { ...state, entities: { ...state.entities, pc_rowan: leveled } };

    // Overspending rejected
    const bad = allocateStatPoints(leveled, { str: 10 }, ruleset, pack);
    expect(bad.ok).toBe(false);

    // Negative delta rejected
    const neg = allocateStatPoints(leveled, { str: -1, vit: 2 }, ruleset, pack);
    expect(neg.ok).toBe(false);

    // Valid spend updates baseAttributes & derived stats
    const prevMaxHp = leveled.derived.max_hp;
    const prevAtk = leveled.derived.atk;
    const after = dispatchGameAction(
      withLeveled,
      { type: 'ALLOCATE_STAT_POINTS', entityId: 'pc_rowan', deltas: { vit: 2, str: 1 } },
      ruleset,
      pack,
    );
    expect(after.entities.pc_rowan.unspentStatPoints).toBe(0);
    expect(after.entities.pc_rowan.derived.max_hp).toBeGreaterThan(prevMaxHp);
    expect(after.entities.pc_rowan.derived.atk).toBeGreaterThan(prevAtk);
  });

  it('auto-allocates stats for auto-build companions and respects manual build mode', () => {
    const state = createInitialGameState(ruleset, pack, { seed: 12 });
    const garrickAuto = state.entities.npc_garrick;
    expect(garrickAuto.buildMode).toBe('auto');
    const afterAuto = grantXp(garrickAuto, getXpToNextLevel(1, ruleset), ruleset, pack);
    expect(afterAuto.entity.unspentStatPoints).toBe(0);
    expect(afterAuto.entity.baseAttributes.vit).toBeGreaterThan(garrickAuto.baseAttributes.vit);

    const switched = dispatchGameAction(
      state,
      { type: 'SET_ENTITY_BUILD_MODE', entityId: 'npc_garrick', mode: 'manual' },
      ruleset,
      pack,
    );
    expect(switched.entities.npc_garrick.buildMode).toBe('manual');
    const afterManual = grantXp(switched.entities.npc_garrick, getXpToNextLevel(1, ruleset), ruleset, pack);
    expect(afterManual.entity.unspentStatPoints).toBe(3);
    expect(afterManual.entity.baseAttributes).toEqual(garrickAuto.baseAttributes);
  });
});
