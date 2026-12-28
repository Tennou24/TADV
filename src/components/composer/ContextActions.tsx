import {
  ArrowRight,
  BedDouble,
  BookOpenText,
  Briefcase,
  Coffee,
  Compass,
  Dumbbell,
  Gift,
  Heart,
  Leaf,
  MessageCircle,
  MessageCircleHeart,
  Moon,
  PackageOpen,
  ShoppingBag,
  Sparkles,
  Swords,
} from 'lucide-react';
import { NodeExit, WorldNode } from '../../types/game';

interface ContextActionsProps {
  node: WorldNode;
  currencyShortLabel?: string;
  readyQuestCount: number;
  chestLooted: boolean;
  combatEnabled?: boolean;
  solMode?: boolean;
  onFight: () => void;
  onGather: () => void;
  onOpenChest: () => void;
  onRest: () => void;
  onRelax?: () => void;
  onSleep?: () => void;
  solNpcsHere?: { id: string; name: string; met: boolean; adviseDone: boolean; giftDone: boolean }[];
  solJobHere?: { id: string; title: string };
  solTrainHere?: { statKey: string; label: string };
  solEventHere?: { id: string; title: string };
  onWorkShift?: (jobId: string) => void;
  onTrain?: () => void;
  onOpenEvent?: (eventId: string) => void;
  onOpenAdvise?: (npcId: string) => void;
  onStartDate?: (npcId: string) => void;
  onMeetNpc?: (npcId: string) => void;
  onOpenBonds?: () => void;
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
  solMode = false,
  onFight,
  onGather,
  onOpenChest,
  onRest,
  onRelax,
  onSleep,
  solNpcsHere,
  solJobHere,
  solTrainHere,
  solEventHere,
  onWorkShift,
  onTrain,
  onOpenEvent,
  onOpenAdvise,
  onStartDate,
  onMeetNpc,
  onOpenBonds,
  onOpenQuests,
  onOpenShop,
  onTalk,
  onExit,
  isExitCharted,
}: ContextActionsProps) {
  if (solMode) {
    return (
      <div className="fade-enter space-y-2 pb-1">
        <div className="no-scrollbar flex gap-2 overflow-x-auto pb-0.5">
          {solEventHere && onOpenEvent && (
            <ActionChip
              icon={<Sparkles size={13} />}
              label={`Event! ${solEventHere.title}`}
              onClick={() => onOpenEvent(solEventHere.id)}
              accent
            />
          )}
          {solJobHere && onWorkShift && (
            <ActionChip
              icon={<Briefcase size={13} />}
              label="Work Shift · 1 slot"
              onClick={() => onWorkShift(solJobHere.id)}
            />
          )}
          {solTrainHere && onTrain && (
            <ActionChip
              icon={<Dumbbell size={13} />}
              label={`${solTrainHere.label} · 1 slot`}
              onClick={onTrain}
            />
          )}
          {onRelax && <ActionChip icon={<Coffee size={13} />} label="Relax / Nap · 1 slot" onClick={onRelax} accent />}
          {onSleep && <ActionChip icon={<Moon size={13} />} label="Sleep → Morning" onClick={onSleep} />}
          {solNpcsHere?.map((npc) =>
            !npc.met ? (
              <ActionChip
                key={`meet-${npc.id}`}
                icon={<MessageCircle size={13} />}
                label={`Meet ${npc.name.split(' ')[0]}`}
                onClick={() => onMeetNpc?.(npc.id)}
                accent
              />
            ) : (
              !npc.adviseDone && (
                <ActionChip
                  key={`adv-${npc.id}`}
                  icon={<MessageCircleHeart size={13} />}
                  label={`Advise ${npc.name.split(' ')[0]}`}
                  onClick={() => onOpenAdvise?.(npc.id)}
                />
              )
            ),
          )}
          {solNpcsHere?.some((npc) => npc.met) && onStartDate && (
            <ActionChip
              icon={<Heart size={13} />}
              label={`Hang Out · ${solNpcsHere.find((n) => n.met)!.name.split(' ')[0]}`}
              onClick={() => onStartDate(solNpcsHere.find((n) => n.met)!.id)}
              accent
            />
          )}
          {solNpcsHere?.some((npc) => npc.met && !npc.giftDone) && onOpenBonds && (
            <ActionChip icon={<Gift size={13} />} label="Give Gift" onClick={onOpenBonds} />
          )}
          {node.hasShop && <ActionChip icon={<ShoppingBag size={13} />} label="Browse counter" onClick={onOpenShop} />}
          {node.ambientNpcs.map((npc) => (
            <ActionChip
              key={npc.id}
              icon={<MessageCircle size={13} />}
              label={`Talk to ${npc.name.split(' ').at(-1)}`}
              onClick={() => onTalk(npc.id)}
            />
          ))}
        </div>
        {node.exits.length > 0 && (
          <div className="flex items-center gap-2">
            <span className="shrink-0 text-[9px] font-extrabold uppercase tracking-[0.16em]" style={{ color: 'var(--p-mute)' }}>
              Walk
            </span>
            <div className="no-scrollbar flex gap-2 overflow-x-auto">
              {node.exits.map((exit) => (
                <button
                  type="button"
                  key={exit.toNodeId}
                  onClick={() => onExit(exit)}
                  className="pressable inline-flex h-10 shrink-0 items-center gap-1.5 rounded-lg border border-white/[0.07] bg-black/15 px-2.5 text-[10px] font-semibold"
                >
                  <ArrowRight size={11} />
                  {exit.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  }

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
