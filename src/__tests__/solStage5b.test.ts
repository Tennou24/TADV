import { describe, expect, it } from 'vitest';
import rawRuleset from '../data/mmorpg-ruleset.json';
import { createSandboxWorldPack } from '../data/sandboxWorld';
import { buildHarborlightWorldState, HARBORLIGHT_EVENTS } from '../data/solTemplates';
import {
  checkOutfitMatchBonus,
  dispatchGameAction,
  getTier5KeepsakeAndTitle,
} from '../engine';
import { GameState } from '../types/game';
import { RulesetSchema } from '../types/ruleset';

const ruleset = RulesetSchema.parse(rawRuleset);

function makeFreshSol() {
  const start = buildHarborlightWorldState({
    campaignId: 'test_sol_s5b',
    seed: 2026,
    protagonistName: 'Alex',
    protagonistAge: 23,
  });
  const pack = createSandboxWorldPack(start);
  return { state: start, pack };
}

describe('Stage 5B — Outfits, Memory Album, Tier 5 Keepsakes & Titles', () => {
  it('grants outfit match bonus when player outfitStyle matches NPC tastes (boosted at Tier 4+)', () => {
    const { state, pack } = makeFreshSol();
    const withOutfit = dispatchGameAction(state, { type: 'SOL_EQUIP_OUTFIT', outfitStyle: 'cozy' }, ruleset, pack);
    // Mika likes/loves cozy — verify helper works deterministically on matching tag
    const ren = {
      ...withOutfit,
      entities: {
        ...withOutfit.entities,
        sol_ren: {
          ...withOutfit.entities.sol_ren,
          lifeProfile: { ...withOutfit.entities.sol_ren.lifeProfile!, likedTags: ['cozy'] },
          relationship: { ...withOutfit.entities.sol_ren.relationship!, tier: 2 as const },
        },
      },
    };
    expect(checkOutfitMatchBonus(ren, 'sol_ren')).toBe(8);
    const renT4 = {
      ...ren,
      entities: {
        ...ren.entities,
        sol_ren: {
          ...ren.entities.sol_ren,
          relationship: { ...ren.entities.sol_ren.relationship!, tier: 4 as const },
        },
      },
    };
    expect(checkOutfitMatchBonus(renT4, 'sol_ren')).toBe(15);
  });

  it('awards unique Tier 5 keepsake, profile title, and Memory Album entry for platonic, QPP, or romantic routes', () => {
    const { state, pack } = makeFreshSol();
    const statuses = ['platonic', 'qpp', 'partner'] as const;
    const titles = new Set<string>();
    for (const status of statuses) {
      const ks = getTier5KeepsakeAndTitle(state.entities.sol_mika, status);
      titles.add(ks.titleUnlocked);
    }
    expect(titles.size).toBe(3);

    const readyT5: GameState = {
      ...state,
      entities: {
        ...state.entities,
        sol_mika: {
          ...state.entities.sol_mika,
          relationship: {
            ...state.entities.sol_mika.relationship!,
            met: true,
            tier: 4 as const,
            bond: 960,
            ready: true,
            status: 'platonic',
          },
        },
      },
    };
    const after = dispatchGameAction(readyT5, { type: 'SOL_ADVANCE_READY_TIER', entityId: 'sol_mika' }, ruleset, pack);
    expect(after.lifeSim!.keepsakes?.length).toBe(1);
    expect(after.lifeSim!.earnedTitles?.length).toBe(1);
    expect(after.lifeSim!.activeTitle).toBeTruthy();
    expect(after.lifeSim!.memoryAlbum?.some((m) => m.kind === 'tier5')).toBe(true);
  });

  it('records Memory Album entry on Heart Events and attaches optional CG asset ID', () => {
    const { state, pack } = makeFreshSol();
    const heart = HARBORLIGHT_EVENTS.find((e) => e.kind === 'heart' && e.entityId === 'sol_mika');
    expect(heart).toBeTruthy();
    const eligibleState: GameState = {
      ...state,
      entities: {
        ...state.entities,
        sol_mika: {
          ...state.entities.sol_mika,
          relationship: {
            ...state.entities.sol_mika.relationship!,
            met: true,
            tier: (heart!.requiredTier ?? 2) as 0 | 1 | 2 | 3 | 4 | 5,
            bond: 260,
          },
        },
      },
    };
    const openChoice = heart!.choices.find((c) => !c.statCheck) ?? heart!.choices[0];
    const afterEv = dispatchGameAction(
      eligibleState,
      { type: 'SOL_RESOLVE_EVENT_CHOICE', eventId: heart!.id, choiceId: openChoice.id },
      ruleset,
      pack,
    );
    const entry = afterEv.lifeSim!.memoryAlbum?.find((m) => m.kind === 'heart');
    expect(entry).toBeTruthy();

    const withCg = dispatchGameAction(
      afterEv,
      { type: 'SOL_SET_MEMORY_CG', memoryId: entry!.id, assetId: 'cg_test_1' },
      ruleset,
      pack,
    );
    expect(withCg.lifeSim!.memoryAlbum?.find((m) => m.id === entry!.id)?.cgAssetId).toBe('cg_test_1');
  });

  it('isolates RPG mode from Stage 5B actions', () => {
    const { state, pack } = makeFreshSol();
    const rpgState: GameState = { ...state, gameMode: 'rpg', lifeSim: undefined };
    expect(dispatchGameAction(rpgState, { type: 'SOL_SET_ACTIVE_TITLE', title: 'Test' }, ruleset, pack)).toBe(rpgState);
    expect(dispatchGameAction(rpgState, { type: 'SOL_EQUIP_OUTFIT', outfitStyle: 'formal' }, ruleset, pack)).toBe(rpgState);
  });
});
