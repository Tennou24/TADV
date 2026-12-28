import { Backpack, BookOpenText, Map, UserRound, UsersRound } from 'lucide-react';
import { cn } from '../../lib/utils';

export type PrimaryPanel = 'character' | 'party' | 'bag' | 'quests' | 'map';

const items = [
  { id: 'character' as const, label: 'Hero', icon: UserRound },
  { id: 'party' as const, label: 'Party', icon: UsersRound },
  { id: 'bag' as const, label: 'Bag', icon: Backpack },
  { id: 'quests' as const, label: 'Journal', icon: BookOpenText },
  { id: 'map' as const, label: 'World', icon: Map },
];

export function BottomNav({
  active,
  readyQuestCount,
  activeQuestCount,
  heroPointBadge = 0,
  partyPointBadge = 0,
  onSelect,
}: {
  active: PrimaryPanel | null;
  readyQuestCount: number;
  activeQuestCount: number;
  heroPointBadge?: number;
  partyPointBadge?: number;
  onSelect: (panel: PrimaryPanel) => void;
}) {
  return (
    <nav aria-label="Game panels" className="grid shrink-0 grid-cols-5 border-t border-white/[0.07] bg-[#0d1118] px-1 pt-0.5">
      {items.map(({ id, label, icon: Icon }) => {
        const selected = active === id;
        const notification =
          id === 'quests'
            ? readyQuestCount
            : id === 'character'
              ? heroPointBadge
              : id === 'party'
                ? partyPointBadge
                : 0;
        const isPointBadge = id === 'character' || id === 'party';
        return (
          <button
            type="button"
            key={id}
            onClick={() => onSelect(id)}
            aria-pressed={selected}
            className={cn('pressable relative flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-t-xl text-[9px] font-bold tracking-wide', selected ? 'bg-amber-200/[0.055] text-amber-200' : 'text-slate-500 hover:text-slate-300')}
          >
            {selected && <span className="absolute top-0 h-0.5 w-6 rounded-full bg-amber-200 shadow-[0_0_10px_rgba(240,207,139,0.4)]" />}
            <span className="relative">
              <Icon size={18} strokeWidth={selected ? 2.2 : 1.7} />
              {notification > 0 && (
                <span
                  className={cn(
                    'absolute -right-2 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-200 px-1 text-[8px] font-black text-slate-950',
                    isPointBadge && 'animate-pulse shadow-[0_0_8px_rgba(251,191,36,0.75)]',
                  )}
                >
                  {notification}
                </span>
              )}
              {id === 'quests' && notification === 0 && activeQuestCount > 0 && <span className="absolute -right-1.5 -top-0.5 h-1.5 w-1.5 rounded-full bg-sky-400" />}
            </span>
            {label}
          </button>
        );
      })}
    </nav>
  );
}
