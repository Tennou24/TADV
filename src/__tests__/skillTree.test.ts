import { describe, expect, it } from 'vitest';
import rawRuleset from '../data/mmorpg-ruleset.json';
import rawWorldPack from '../data/mmorpg-world-pack.json';
import {
  applyLlmSkillTreeFlavor,
  autoInvestSkillPoints,
  createInitialGameState,
  dispatchGameAction,
  evaluateCompanionGambit,
  generateDeterministicSkillTree,
  startEncounter,
  stripPrevious,
} from '../engine';
import { WorldPack, WorldPackSchema } from '../types/game';
import { Ruleset, RulesetSchema } from '../types/ruleset';

const ruleset: Ruleset = RulesetSchema.parse(rawRuleset);
const pack: WorldPack = WorldPackSchema.parse(rawWorldPack) as WorldPack;

describe('Phase 3 — Dynamic 3x10 Skill Tree, passives, loadout, LLM skinning & gambit integration', () => {
  it('builds a 3-path x 10-tier tree for both protagonist and companions with Path 0 T1 unlocked', () => {
    const state = createInitialGameState(ruleset, pack, { seed: 21 });
    for (const id of state.partyIds) {
      const ent = state.entities[id];
      expect(ent.skillTree).toBeDefined();
      expect(ent.skillTree!.paths.length).toBe(3);
      for (const path of ent.skillTree!.paths) {
        expect(path.nodes.length).toBe(10);
      }
      expect(ent.skillTree!.paths[0].nodes[0].unlocked).toBe(true);
      expect(ent.equippedSkillIds).toContain(ent.skillTree!.paths[0].nodes[0].id);
    }
  });

  it('binds LLM thematic names/descriptions while locking deterministic engine math', () => {
    const state = createInitialGameState(ruleset, pack, { seed: 22 });
    const baseTree = generateDeterministicSkillTree(state.entities.pc_rowan);
    const origT1Mp = baseTree.paths[0].nodes[0].skillDef!.mpCost;
    const origT10Sp = baseTree.paths[0].nodes[9].spCost;

    const llmJson = JSON.stringify({
      characterSummary: 'Ash-scarred duelist',
      paths: [
        {
          name: 'Cinder Blade',
          nodes: [
            { tier: 1, name: 'Spark Cut', description: 'Quick ignition slash.', element: 'fire', mpCost: 0, damageMult: 999 },
            { tier: 10, name: 'Solar Finisher', description: 'Capstone blaze.', element: 'fire', spCost: 0 },
          ],
        },
        { name: 'Iron Gale', nodes: [{ tier: 1, name: 'Wind Feint', description: 'Fast lunge.', element: 'lightning' }] },
        { name: 'Pale Ash', nodes: [{ tier: 1, name: 'Ash Veil', description: 'Grim opener.', element: 'void' }] },
      ],
    });
    const skinned = applyLlmSkillTreeFlavor(baseTree, llmJson);
    expect(skinned.ok).toBe(true);
    if (!skinned.ok) return;
    expect(skinned.tree.generatedBy).toBe('llm');
    expect(skinned.tree.paths[0].name).toBe('Cinder Blade');
    expect(skinned.tree.paths[0].nodes[0].name).toBe('Spark Cut');
    expect(skinned.tree.paths[0].nodes[0].skillDef!.element).toBe('fire');
    // Engine math remains strictly locked!
    expect(skinned.tree.paths[0].nodes[0].skillDef!.mpCost).toBe(origT1Mp);
    expect(skinned.tree.paths[0].nodes[9].spCost).toBe(origT10Sp);
    expect(skinned.tree.paths[0].nodes[0].skillDef!.damageMult).toBeLessThan(2);
  });

  it('enforces prerequisites & SP on UNLOCK_SKILL_NODE, applies passive stats, supports equip/reorder/respec', () => {
    let state = createInitialGameState(ruleset, pack, { seed: 23 });
    const player = state.entities.pc_rowan;
    const t2Node = player.skillTree!.paths[0].nodes[1];
    const t3Node = player.skillTree!.paths[0].nodes[2];

    // Cannot skip to T3 before unlocking T2
    const skipAttempt = dispatchGameAction(
      state,
      { type: 'UNLOCK_SKILL_NODE', entityId: 'pc_rowan', nodeId: t3Node.id },
      ruleset,
      pack,
    );
    expect(skipAttempt.entities.pc_rowan.skillTree!.paths[0].nodes[2].unlocked).toBe(false);

    // Unlock T2 passive (+3 ATK, +15 Max HP) with starting 1 SP
    const prevMaxHp = player.derived.max_hp;
    state = dispatchGameAction(
      state,
      { type: 'UNLOCK_SKILL_NODE', entityId: 'pc_rowan', nodeId: t2Node.id },
      ruleset,
      pack,
    );
    expect(state.entities.pc_rowan.skillTree!.paths[0].nodes[1].unlocked).toBe(true);
    expect(state.entities.pc_rowan.unspentSkillPoints).toBe(0);
    expect(state.entities.pc_rowan.derived.max_hp).toBe(prevMaxHp + 15);

    // Equip / reorder / unequip
    const eqListBefore = [...state.entities.pc_rowan.equippedSkillIds!];
    expect(eqListBefore.length).toBeGreaterThanOrEqual(2);
    state = dispatchGameAction(
      state,
      { type: 'REORDER_EQUIPPED_SKILL', entityId: 'pc_rowan', skillId: eqListBefore[1], direction: 'left' },
      ruleset,
      pack,
    );
    expect(state.entities.pc_rowan.equippedSkillIds![0]).toBe(eqListBefore[1]);

    state = dispatchGameAction(
      state,
      { type: 'UNEQUIP_SKILL', entityId: 'pc_rowan', skillId: eqListBefore[1] },
      ruleset,
      pack,
    );
    expect(state.entities.pc_rowan.equippedSkillIds).not.toContain(eqListBefore[1]);

    state = dispatchGameAction(
      state,
      { type: 'EQUIP_SKILL', entityId: 'pc_rowan', skillId: eqListBefore[1] },
      ruleset,
      pack,
    );
    expect(state.entities.pc_rowan.equippedSkillIds).toContain(eqListBefore[1]);

    // Respec refunds T2 SP and reverts passive HP bonus
    state = dispatchGameAction(state, { type: 'RESPEC_SKILL_TREE', entityId: 'pc_rowan' }, ruleset, pack);
    expect(state.entities.pc_rowan.unspentSkillPoints).toBe(1);
    expect(state.entities.pc_rowan.derived.max_hp).toBe(prevMaxHp);
  });

  it('auto-invests companion SP and dynamically evaluates equipped skill tree skills in gambits', () => {
    const state = createInitialGameState(ruleset, pack, { seed: 24 });
    const compWithSp = { ...state.entities.npc_mira, unspentSkillPoints: 2, gambits: [] };
    const invested = autoInvestSkillPoints(compWithSp, ruleset, pack);
    expect(invested.unspentSkillPoints).toBe(0);
    expect(invested.skillTree!.paths[0].nodes[2].unlocked).toBe(true); // T3 active unlocked!

    const combatState = startEncounter(
      { ...stripPrevious(state), currentNodeId: 'node_field', autoRoll: true, entities: { ...state.entities, npc_mira: invested } },
      ruleset,
      pack,
      ['mob_moss_slime'],
    );
    const hurtHero = { ...combatState.entities.pc_rowan, pools: { ...combatState.entities.pc_rowan.pools, hp: 5 } };
    const decision = evaluateCompanionGambit(
      combatState.entities.npc_mira,
      [hurtHero, combatState.entities.npc_garrick, combatState.entities.npc_mira],
      combatState.combat!,
      pack,
    );
    expect(decision.kind).toBe('skill');
    if (decision.kind === 'skill') {
      expect(decision.skill.tag).toBe('heal');
      expect(decision.targetId).toBe('pc_rowan');
    }
  });
});
