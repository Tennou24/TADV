import {
  CraftingRecipe,
  Entity,
  InventoryEntry,
  ItemDef,
  LootTable,
  ShopStockEntry,
  WorldPack,
} from '../types/game';
import { Ruleset } from '../types/ruleset';
import { nextRandom, randomInt } from './rng';
import { getItemDef, recalculateEntityDerived } from './stats';

export function getItemPrice(item: ItemDef, ruleset: Ruleset, priceOverride?: number): number {
  if (priceOverride !== undefined) return priceOverride;
  const tier = ruleset.rarityTiers.find((r) => r.key === item.rarity);
  const mult = tier?.priceMult ?? 1;
  return Math.max(1, Math.round(item.baseValue * (item.type === 'consumable' || item.type === 'material' ? 1 : mult)));
}

export function getSellPrice(item: ItemDef, ruleset: Ruleset): number {
  return Math.max(1, Math.floor(getItemPrice(item, ruleset) * 0.5));
}

export function countItem(inventory: InventoryEntry[], itemId: string): number {
  return inventory
    .filter((entry) => entry.itemId === itemId)
    .reduce((sum, entry) => sum + entry.qty, 0);
}

export function addItemToInventory(
  inventory: InventoryEntry[],
  itemId: string,
  qty: number,
  pack: WorldPack,
): InventoryEntry[] {
  if (qty <= 0) return inventory;
  const def = getItemDef(pack, itemId);
  if (!def) return inventory;

  const next = inventory.map((e) => ({ ...e }));
  let remaining = qty;

  if (def.stackable) {
    for (const entry of next) {
      if (entry.itemId === itemId && entry.qty < def.maxStack) {
        const add = Math.min(remaining, def.maxStack - entry.qty);
        entry.qty += add;
        remaining -= add;
        if (remaining <= 0) break;
      }
    }
    while (remaining > 0) {
      const chunk = Math.min(remaining, def.maxStack);
      next.push({ itemId, qty: chunk });
      remaining -= chunk;
    }
  } else {
    for (let i = 0; i < remaining; i++) {
      next.push({ itemId, qty: 1 });
    }
  }

  return next;
}

export function removeItemFromInventory(
  inventory: InventoryEntry[],
  itemId: string,
  qty: number,
): { inventory: InventoryEntry[]; ok: boolean } {
  if (qty < 0) return { inventory, ok: false };
  if (qty === 0) return { inventory, ok: true };
  if (countItem(inventory, itemId) < qty) return { inventory, ok: false };

  let remaining = qty;
  const next: InventoryEntry[] = [];
  for (const entry of inventory) {
    if (entry.itemId === itemId && remaining > 0) {
      if (entry.qty > remaining) {
        next.push({ ...entry, qty: entry.qty - remaining });
        remaining = 0;
      } else {
        remaining -= entry.qty;
      }
    } else {
      next.push({ ...entry });
    }
  }

  return { inventory: next, ok: true };
}

export function equipItemOnEntity(
  entity: Entity,
  inventory: InventoryEntry[],
  itemId: string,
  ruleset: Ruleset,
  pack: WorldPack,
): { entity: Entity; inventory: InventoryEntry[]; ok: boolean; message: string } {
  const item = getItemDef(pack, itemId);
  if (!item || !item.slot) {
    return { entity, inventory, ok: false, message: 'That item cannot be equipped.' };
  }
  const removed = removeItemFromInventory(inventory, itemId, 1);
  if (!removed.ok) {
    return { entity, inventory, ok: false, message: `You do not have ${item.name} in inventory.` };
  }

  let nextInv = removed.inventory;
  const prevItemId = entity.equipment[item.slot];
  if (prevItemId) {
    nextInv = getItemDef(pack, prevItemId)
      ? addItemToInventory(nextInv, prevItemId, 1, pack)
      : [...nextInv, { itemId: prevItemId, qty: 1 }];
  }

  const nextEntity = recalculateEntityDerived(
    {
      ...entity,
      equipment: {
        ...entity.equipment,
        [item.slot]: item.id,
      },
    },
    ruleset,
    pack,
  );

  return {
    entity: nextEntity,
    inventory: nextInv,
    ok: true,
    message: `${entity.name} equipped ${item.name}${prevItemId ? ` (returned ${getItemDef(pack, prevItemId)?.name ?? prevItemId} to bag)` : ''}.`,
  };
}

export function unequipSlotOnEntity(
  entity: Entity,
  inventory: InventoryEntry[],
  slot: string,
  ruleset: Ruleset,
  pack: WorldPack,
): { entity: Entity; inventory: InventoryEntry[]; ok: boolean; message: string } {
  const currentId = entity.equipment[slot];
  if (!currentId) {
    return { entity, inventory, ok: false, message: 'That slot is already empty.' };
  }
  const item = getItemDef(pack, currentId);
  const nextInv = item
    ? addItemToInventory(inventory, currentId, 1, pack)
    : [...inventory, { itemId: currentId, qty: 1 }];
  const nextEntity = recalculateEntityDerived(
    {
      ...entity,
      equipment: {
        ...entity.equipment,
        [slot]: null,
      },
    },
    ruleset,
    pack,
  );
  return {
    entity: nextEntity,
    inventory: nextInv,
    ok: true,
    message: `${entity.name} unequipped ${item?.name ?? currentId}.`,
  };
}

export interface LootRollResult {
  gold: number;
  items: InventoryEntry[];
  seed: number;
}

export function rollLootTable(seed: number, table: LootTable): LootRollResult {
  let currentSeed = seed;
  const goldStep = randomInt(currentSeed, table.goldMin, table.goldMax);
  currentSeed = goldStep.seed;
  const gold = goldStep.value;

  const items: InventoryEntry[] = [];
  for (const entry of table.entries) {
    const chanceStep = nextRandom(currentSeed);
    currentSeed = chanceStep.seed;
    if (entry.dropChance > 0 && chanceStep.value < entry.dropChance) {
      const qtyStep = randomInt(currentSeed, entry.minQty, entry.maxQty);
      currentSeed = qtyStep.seed;
      const existing = items.find((i) => i.itemId === entry.itemId);
      if (existing) existing.qty += qtyStep.value;
      else items.push({ itemId: entry.itemId, qty: qtyStep.value });
    }
  }

  return { gold, items, seed: currentSeed };
}

export function buyShopItem(
  stock: ShopStockEntry[],
  inventory: InventoryEntry[],
  gold: number,
  itemId: string,
  ruleset: Ruleset,
  pack: WorldPack,
): { stock: ShopStockEntry[]; inventory: InventoryEntry[]; gold: number; ok: boolean; message: string } {
  const entry = stock.find((s) => s.itemId === itemId);
  const item = getItemDef(pack, itemId);
  if (!entry || !item) {
    return { stock, inventory, gold, ok: false, message: 'Item not sold here.' };
  }
  if (entry.currentQty <= 0) {
    return { stock, inventory, gold, ok: false, message: `${item.name} is out of stock until 06:00 restock.` };
  }
  const price = getItemPrice(item, ruleset, entry.priceOverride);
  const currShort = ruleset.currencies[0]?.shortLabel ?? 'g';
  const currName = ruleset.currencies[0]?.label?.toLowerCase() ?? 'gold';
  if (gold < price) {
    return { stock, inventory, gold, ok: false, message: `Not enough ${currName} (need ${price}${currShort}, have ${gold}${currShort}).` };
  }

  const nextStock = stock.map((s) => (s.itemId === itemId ? { ...s, currentQty: s.currentQty - 1 } : s));
  const nextInv = addItemToInventory(inventory, itemId, 1, pack);
  return {
    stock: nextStock,
    inventory: nextInv,
    gold: gold - price,
    ok: true,
    message: `Bought ${item.name} for ${price}${currShort}.`,
  };
}

export function sellInventoryItem(
  inventory: InventoryEntry[],
  gold: number,
  itemId: string,
  ruleset: Ruleset,
  pack: WorldPack,
): { inventory: InventoryEntry[]; gold: number; ok: boolean; message: string } {
  const item = getItemDef(pack, itemId);
  if (!item) {
    return { inventory, gold, ok: false, message: 'Unknown item.' };
  }
  const removed = removeItemFromInventory(inventory, itemId, 1);
  if (!removed.ok) {
    return { inventory, gold, ok: false, message: `No ${item.name} to sell.` };
  }
  const value = getSellPrice(item, ruleset);
  const currShort = ruleset.currencies[0]?.shortLabel ?? 'g';
  return {
    inventory: removed.inventory,
    gold: gold + value,
    ok: true,
    message: `Sold ${item.name} for +${value}${currShort}.`,
  };
}

export function canCraftRecipe(recipe: CraftingRecipe, inventory: InventoryEntry[], gold: number): boolean {
  if (gold < recipe.goldCost) return false;
  return recipe.ingredients.every((ing) => countItem(inventory, ing.itemId) >= ing.qty);
}

export function craftRecipe(
  recipe: CraftingRecipe,
  inventory: InventoryEntry[],
  gold: number,
  pack: WorldPack,
): { inventory: InventoryEntry[]; gold: number; ok: boolean; message: string; outputItemId?: string; outputQty?: number } {
  const outputDef = getItemDef(pack, recipe.outputItemId);
  if (!outputDef) {
    return { inventory, gold, ok: false, message: 'Recipe output item missing.' };
  }
  if (gold < recipe.goldCost) {
    return { inventory, gold, ok: false, message: `Need ${recipe.goldCost}g crafting fee.` };
  }

  let nextInv = inventory;
  for (const ing of recipe.ingredients) {
    const res = removeItemFromInventory(nextInv, ing.itemId, ing.qty);
    if (!res.ok) {
      const ingName = getItemDef(pack, ing.itemId)?.name ?? ing.itemId;
      return { inventory, gold, ok: false, message: `Missing ${ing.qty}x ${ingName}.` };
    }
    nextInv = res.inventory;
  }

  nextInv = addItemToInventory(nextInv, recipe.outputItemId, recipe.outputQty, pack);
  return {
    inventory: nextInv,
    gold: gold - recipe.goldCost,
    ok: true,
    message: `Crafted ${recipe.outputQty}x ${outputDef.name}${recipe.goldCost ? ` (-${recipe.goldCost}g)` : ''}.`,
    outputItemId: recipe.outputItemId,
    outputQty: recipe.outputQty,
  };
}
