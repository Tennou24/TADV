import {
  ArrowRight,
  BedDouble,
  BookOpenText,
  Compass,
  Leaf,
  MessageCircle,
  PackageOpen,
  ShoppingBag,
  Swords,
} from 'lucide-react';
import { NodeExit, WorldNode } from '../../types/game';

interface ContextActionsProps {
  node: WorldNode;
  currencyShortLabel?: string;
  readyQuestCount: number;
  chestLooted: boolean;
  combatEnabled?: boolean;
  onFight: () => void;
  onGather: () => void;
  onOpenChest: () => void;
  onRest: () => void;
  onOpenQuests: () => void;
  onOpenShop: () => void;
  onTalk: (npcId: string) => void;
  onExit: (exit: NodeExit) => void;
  isExitCharted: (exit: NodeExit) => boolean;
}

function ActionChip({ icon, label, onClick, accent = false }: { icon: React.ReactNode; label: string; onClick: () => void; accent?: boolean }) {
  return (
    <button type="button" onClick={onClick} className={`pressable inline-flex h-11 shrink-0 items-center gap-1.5 rounded-xl border px-3 text-[10px] font-bold ${accent ? 'border-amber-200/25 bg-amber-200/10 text-amber-100' : 'border-white/[0.09] bg-white/[0.04] text-slate-300 hover:bg-white/[0.075]'}`}>
      {icon}{label}
    </button>
  );
}

export function ContextActions({
  node,
  currencyShortLabel = 'g',
  readyQuestCount,
  chestLooted,
  combatEnabled = true,
  onFight,
  onGather,
  onOpenChest,
  onRest,
  onOpenQuests,
  onOpenShop,
  onTalk,
  onExit,
  isExitCharted,
}: ContextActionsProps) {
  const canRest = node.innCost !== undefined || (node.safeZone && node.nodeType === 'town');
  const restLabel = node.innCost && node.innCost > 0 ? `Rest · ${node.innCost}${currencyShortLabel}` : 'Rest';
  return (
    <div className="fade-enter space-y-2 pb-1">
      <div className="no-scrollbar flex gap-2 overflow-x-auto pb-0.5">
        {combatEnabled && node.encounterTable.length > 0 && <ActionChip icon={<Swords size={13} />} label="Hunt" onClick={onFight} accent />}
        {node.gatherTableId && <ActionChip icon={<Leaf size={13} />} label="Forage" onClick={onGather} />}
        {node.chestLootTableId && !chestLooted && <ActionChip icon={<PackageOpen size={13} />} label="Open chest" onClick={onOpenChest} accent />}
        {canRest && <ActionChip icon={<BedDouble size={13} />} label={restLabel} onClick={onRest} />}
        {node.hasBountyBoard && <ActionChip icon={<BookOpenText size={13} />} label={`Contracts${readyQuestCount ? ` · ${readyQuestCount} ready` : ''}`} onClick={onOpenQuests} />}
        {node.hasShop && <ActionChip icon={<ShoppingBag size={13} />} label="Shop & craft" onClick={onOpenShop} />}
        {node.ambientNpcs.map((npc) => <ActionChip key={npc.id} icon={<MessageCircle size={13} />} label={`Talk to ${npc.name.split(' ').at(-1)}`} onClick={() => onTalk(npc.id)} />)}
      </div>
      {node.exits.length > 0 && (
        <div className="flex items-center gap-2">
          <span className="shrink-0 text-[9px] font-extrabold uppercase tracking-[0.16em] text-slate-600">Travel</span>
          <div className="no-scrollbar flex gap-2 overflow-x-auto">
            {node.exits.map((exit) => {
              const charted = isExitCharted(exit);
              return (
                <button type="button" key={exit.toNodeId} onClick={() => onExit(exit)} className={`pressable inline-flex h-11 shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-[10px] font-semibold ${charted ? 'border-white/[0.07] bg-black/15 text-slate-400 hover:text-slate-200' : 'border-violet-400/25 bg-violet-400/10 text-violet-200'}`}>
                  {charted ? <ArrowRight size={11} /> : <Compass size={11} />}
                  {exit.label.replace(' (Uncharted)', '')}<span className="text-slate-600">· {exit.travelMinutes}m</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
