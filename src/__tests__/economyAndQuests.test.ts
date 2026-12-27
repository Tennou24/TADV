import { describe, expect, it } from 'vitest';
import rawRuleset from '../data/mmorpg-ruleset.json';
import rawWorldPack from '../data/mmorpg-world-pack.json';
import {
  acceptBounty,
  advanceClockMinutes,
  applyQuestEventHook,
  buyShopItem,
  countItem,
  craftRecipe,
  createInitialGameState,
  equipItemOnEntity,
  sellInventoryItem,
  stripPrevious,
  unequipSlotOnEntity,
} from '../engine';
import { WorldPack, WorldPackSchema } from '../types/game';
import { Ruleset, RulesetSchema } from '../types/ruleset';

const ruleset: Ruleset = RulesetSchema.parse(rawRuleset);
const pack: WorldPack = WorldPackSchema.parse(rawWorldPack) as WorldPack;

describe('inventory, crafting, clock resets, and quest hooks', () => {
  it('recalculates derived stats automatically when equipping and unequipping gear', () => {
    const state = createInitialGameState(ruleset, pack, { seed: 1 });
    const baseAtk = state.entities.pc_rowan.derived.atk;
    const withSword = {
      ...state,
      inventory: [...state.inventory, { itemId: 'item_brute_maul', qty: 1 }],
    };

    const equipped = equipItemOnEntity(withSword.entities.pc_rowan, withSword.inventory, 'item_brute_maul', ruleset, pack);
    expect(equipped.ok).toBe(true);
    expect(equipped.entity.derived.atk).toBeGreaterThan(baseAtk);
    // Previous iron blade returned to bag
    expect(countItem(equipped.inventory, 'item_iron_blade')).toBe(1);

    const unequipped = unequipSlotOnEntity(equipped.entity, equipped.inventory, 'weapon', ruleset, pack);
    expect(unequipped.ok).toBe(true);
    expect(unequipped.entity.derived.atk).toBeLessThan(baseAtk);
  });

  it('buys, sells, and crafts items accurately', () => {
    const state = createInitialGameState(ruleset, pack, { seed: 1 });
    const stock = state.shopStock.node_shop;

    const bought = buyShopItem(stock, state.inventory, 75, 'item_health_potion', ruleset, pack);
    expect(bought.ok).toBe(true);
    expect(bought.gold).toBe(57);
    expect(countItem(bought.inventory, 'item_health_potion')).toBe(5);

    const sold = sellInventoryItem(bought.inventory, bought.gold, 'item_health_potion', ruleset, pack);
    expect(sold.ok).toBe(true);
    expect(sold.gold).toBe(66);

    const potionRecipe = pack.craftingRecipes.find((r) => r.id === 'recipe_health_potion')!;
    const craftInv = [
      { itemId: 'item_herb_sprig', qty: 2 },
      { itemId: 'item_slime_gel', qty: 1 },
    ];
    const crafted = craftRecipe(potionRecipe, craftInv, 20, pack);
    expect(crafted.ok).toBe(true);
    expect(crafted.gold).toBe(15);
    expect(countItem(crafted.inventory, 'item_health_potion')).toBe(2);
  });

  it('refreshes shop stock and repeatable bounties across the 06:00 daily boundary', () => {
    const state = stripPrevious(createInitialGameState(ruleset, pack, { seed: 1 }));
    // Deplete shop stock and mark one repeatable bounty turned in
    const depletedStock = state.shopStock.node_shop.map((e) =>
      e.itemId === 'item_oak_longbow' ? { ...e, currentQty: 0 } : e,
    );
    const turnedIn = state.bounties.map((q) =>
      q.templateId === 'bt_slime_cull' ? { ...q, status: 'turned_in' as const } : q,
    );

    const modified = {
      ...state,
      shopStock: { node_shop: depletedStock },
      bounties: turnedIn,
    };

    // Start is Day 1 08:00; +23 hours = Day 2 07:00 (crosses 06:00!)
    const advanced = advanceClockMinutes(modified, 23 * 60, ruleset, pack);
    expect(advanced.messages.length).toBeGreaterThan(0);
    expect(advanced.state.shopStock.node_shop.find((s) => s.itemId === 'item_oak_longbow')?.currentQty).toBe(1);
    expect(
      advanced.state.bounties.some((q) => q.templateId === 'bt_slime_cull' && q.status === 'available'),
    ).toBe(true);
  });

  it('fires all four deterministic quest hooks', () => {
    const state = createInitialGameState(ruleset, pack, { seed: 1 });
    let bounties = state.bounties;
    for (const q of bounties) {
      bounties = acceptBounty(bounties, q.id).bounties;
    }

    bounties = applyQuestEventHook(bounties, 'onMobKilled', 'mob_moss_slime', 2).bounties;
    expect(bounties.find((q) => q.templateId === 'bt_slime_cull')?.status).toBe('completed');

    bounties = applyQuestEventHook(bounties, 'onItemLooted', 'item_herb_sprig', 2).bounties;
    expect(bounties.find((q) => q.templateId === 'bt_herb_gather')?.status).toBe('completed');

    bounties = applyQuestEventHook(bounties, 'onNodeEntered', 'node_dungeon', 1).bounties;
    expect(bounties.find((q) => q.templateId === 'bt_scout_cavern')?.status).toBe('completed');

    bounties = applyQuestEventHook(bounties, 'onDialogueFlag', 'spoke_toma', 1).bounties;
    expect(bounties.find((q) => q.templateId === 'bt_guild_checkin')?.status).toBe('completed');
  });
});
