import { useEffect, useMemo, useState } from 'react';
import {
  Backpack,
  Check,
  Coins,
  Hammer,
  Search,
  ShoppingBag,
  Sparkles,
} from 'lucide-react';
import { canCraftRecipe, findWorldNode, getItemDef, getItemPrice, getSellPrice } from '../../engine';
import { cn } from '../../lib/utils';
import { ItemDef } from '../../types/game';
import { ActionButton, Badge, EmptyState } from '../ui/AppUI';
import { getRarityColor, PanelCard, PanelSectionTitle, PanelTabs } from './PanelShared';
import { DrawerProps } from './types';

type InventoryFilter = 'all' | 'gear' | 'consumable' | 'material';

export function InventoryPanel(props: DrawerProps) {
  const [section, setSection] = useState<'inventory' | 'shop'>(props.tab === 'shop' ? 'shop' : 'inventory');
  const [filter, setFilter] = useState<InventoryFilter>('all');
  const [search, setSearch] = useState('');
  const [expandedItem, setExpandedItem] = useState<string | null>(null);
  const { state, pack, dispatch } = props;
  const node = findWorldNode(pack, state, state.currentNodeId);
  const player = state.partyIds.map((id) => state.entities[id]).find((entity) => entity?.isPlayer);
  const shopStock = state.shopStock[state.currentNodeId] ?? [];

  useEffect(() => setSection(props.tab === 'shop' ? 'shop' : 'inventory'), [props.tab]);

  const items = useMemo(() => state.inventory.map((entry) => ({ entry, item: getItemDef(pack, entry.itemId) })).filter((value): value is { entry: typeof state.inventory[number]; item: ItemDef } => {
    if (!value.item) return false;
    if (search && !`${value.item.name} ${value.item.description}`.toLowerCase().includes(search.toLowerCase())) return false;
    if (filter === 'gear') return Boolean(value.item.slot);
    if (filter === 'consumable') return value.item.type === 'consumable';
    if (filter === 'material') return value.item.type === 'material';
    return true;
  }), [state.inventory, pack, filter, search]);

  const setInventorySection = () => {
    setSection('inventory');
    if (props.tab === 'shop') props.onSwitchTab('bag');
  };

  return (
    <div className="space-y-4">
      <div className="surface flex items-center gap-3 rounded-2xl p-3.5">
        <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-amber-200/15 bg-amber-200/[0.06] text-amber-200"><Coins size={18} /></span>
        <div className="flex-1"><div className="text-[9px] font-extrabold uppercase tracking-widest text-slate-600">Party funds</div><div className="text-lg font-extrabold text-amber-100">{state.currencies.gold ?? 0} <span className="text-xs text-amber-200/50">{props.ruleset.currencies[0]?.label.toLowerCase() ?? 'gold'}</span></div></div>
        <Badge>{state.inventory.reduce((sum, entry) => sum + entry.qty, 0)} items</Badge>
      </div>
      <PanelTabs value={section} onChange={setSection} options={[{ id: 'inventory', label: 'Inventory' }, { id: 'shop', label: 'Shop & crafting' }]} />

      {section === 'inventory' ? (
        <>
          <div className="relative"><Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-600" /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search your pack" aria-label="Search inventory" className="min-h-11 w-full rounded-xl border border-white/[0.08] bg-black/20 pl-9 pr-3 text-xs text-slate-200 placeholder:text-slate-600 focus:border-amber-200/30 focus:outline-none" /></div>
          <div className="no-scrollbar flex gap-1.5 overflow-x-auto">{(['all', 'gear', 'consumable', 'material'] as const).map((value) => <button type="button" key={value} onClick={() => setFilter(value)} className={cn('pressable h-8 shrink-0 rounded-lg border px-3 text-[10px] font-bold capitalize', filter === value ? 'border-amber-200/25 bg-amber-200/10 text-amber-100' : 'border-white/[0.07] text-slate-500')}>{value}</button>)}</div>
          {items.length === 0 ? <EmptyState icon={<Backpack size={20} />} title={state.inventory.length ? 'No matching items' : 'Your pack is empty'} description={state.inventory.length ? 'Try a different search or category.' : 'Loot, quest rewards, and purchases will appear here.'} /> : (
            <div className="space-y-2.5">{items.map(({ entry, item }) => {
              const expanded = expandedItem === item.id;
              const usable = item.consumableEffect && (state.combat?.active ? item.consumableEffect.usableInCombat : item.consumableEffect.usableOutOfCombat);
              const equipped = item.slot && player ? getItemDef(pack, player.equipment[item.slot]) : undefined;
              return (
                <PanelCard key={item.id} className={cn('transition', expanded && 'border-amber-200/20')}>
                  <button type="button" onClick={() => setExpandedItem(expanded ? null : item.id)} className="w-full text-left">
                    <div className="flex items-start gap-3">
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/[0.08] bg-black/20" style={{ color: getRarityColor(props, item.rarity) }}>{item.slot ? <Sparkles size={17} /> : <Backpack size={17} />}</span>
                      <div className="min-w-0 flex-1"><div className="flex items-center gap-2"><h3 className="truncate text-sm font-bold" style={{ color: getRarityColor(props, item.rarity) }}>{item.name}</h3><Badge className="shrink-0">×{entry.qty}</Badge></div><div className="mt-0.5 text-[9px] font-bold uppercase tracking-wider text-slate-600">{item.rarity} · {item.type}</div></div>
                    </div>
                    <p className="mt-2 font-serif text-[13px] leading-5 text-slate-400">{item.description}</p>
                  </button>
                  {expanded && (
                    <div className="fade-enter mt-3 border-t border-white/[0.07] pt-3">
                      {item.statModifiers && <div className="mb-2 flex flex-wrap gap-1.5">{Object.entries(item.statModifiers).map(([key, value]) => <span key={key} className="rounded-md bg-sky-300/[0.07] px-2 py-1 font-mono text-[9px] font-bold text-sky-300">{key.toUpperCase()} {value >= 0 ? '+' : ''}{value}</span>)}</div>}
                      {equipped && <p className="mb-2 text-[10px] text-slate-500">Currently equipped: <span className="font-semibold text-slate-300">{equipped.name}</span></p>}
                      <div className="flex flex-wrap gap-2">
                        {usable && player && <ActionButton variant="primary" onClick={() => dispatch({ type: 'USE_ITEM', itemId: item.id, targetId: player.id })}><Check size={13} />Use</ActionButton>}
                        {item.slot && !state.combat?.active && state.partyIds.map((id) => {
                          const entity = state.entities[id];
                          return entity ? <ActionButton key={id} onClick={() => dispatch({ type: 'EQUIP_ITEM', entityId: id, itemId: item.id })}>Equip {entity.name.split(' ')[0]}</ActionButton> : null;
                        })}
                        {node?.hasShop && !state.combat?.active && <ActionButton variant="ghost" onClick={() => dispatch({ type: 'SELL_ITEM', itemId: item.id })}>Sell +{getSellPrice(item, props.ruleset)}{props.ruleset.currencies[0]?.shortLabel ?? 'g'}</ActionButton>}
                      </div>
                    </div>
                  )}
                </PanelCard>
              );
            })}</div>
          )}
        </>
      ) : !node?.hasShop ? (
        <EmptyState icon={<ShoppingBag size={20} />} title="No merchant here" description="There is no shop in this location. Your inventory remains available anywhere." action={<ActionButton onClick={setInventorySection}>Return to inventory</ActionButton>} />
      ) : (
        <>
          <PanelCard><PanelSectionTitle title="Merchant stock" detail={`${node.name} · restocks each morning`} /><div className="space-y-2">{shopStock.map((entry) => {
            const item = getItemDef(pack, entry.itemId);
            if (!item) return null;
            const price = getItemPrice(item, props.ruleset, entry.priceOverride);
            return <div key={entry.itemId} className="flex items-center gap-3 rounded-xl border border-white/[0.06] bg-black/20 p-2.5"><div className="min-w-0 flex-1"><div className="truncate text-xs font-bold" style={{ color: getRarityColor(props, item.rarity) }}>{item.name}</div><div className="mt-1 text-[9px] text-slate-600">{entry.currentQty} in stock</div></div><ActionButton variant="primary" disabled={Boolean(state.combat?.active) || entry.currentQty <= 0 || (state.currencies.gold ?? 0) < price} onClick={() => dispatch({ type: 'BUY_ITEM', itemId: item.id })}>Buy · {price}{props.ruleset.currencies[0]?.shortLabel ?? 'g'}</ActionButton></div>;
          })}</div></PanelCard>
          {node.hasCrafting && <PanelCard><PanelSectionTitle title="Crafting" detail={`Recipes use party inventory and ${props.ruleset.currencies[0]?.label.toLowerCase() ?? 'gold'} immediately.`} /><div className="space-y-2">{pack.craftingRecipes.map((recipe) => {
            const output = getItemDef(pack, recipe.outputItemId);
            const craftable = !state.combat?.active && canCraftRecipe(recipe, state.inventory, state.currencies.gold ?? 0);
            return <div key={recipe.id} className="rounded-xl border border-white/[0.06] bg-black/20 p-3"><div className="flex items-center gap-2"><Hammer size={14} className="text-amber-200/60" /><span className="text-xs font-bold text-slate-200">{recipe.outputQty}× {output?.name ?? recipe.outputItemId}</span><ActionButton className="ml-auto" disabled={!craftable} onClick={() => dispatch({ type: 'CRAFT_RECIPE', recipeId: recipe.id })}>Craft</ActionButton></div><p className="mt-2 text-[10px] leading-4 text-slate-500">{recipe.ingredients.map((ingredient) => `${ingredient.qty}× ${getItemDef(pack, ingredient.itemId)?.name ?? ingredient.itemId}`).join(' · ')}{recipe.goldCost > 0 ? ` · ${recipe.goldCost}${props.ruleset.currencies[0]?.shortLabel ?? 'g'}` : ''}</p></div>;
          })}</div></PanelCard>}
        </>
      )}
    </div>
  );
}
