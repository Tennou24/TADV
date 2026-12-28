import {
  Backpack,
  BookOpenText,
  CalendarHeart,
  HeartHandshake,
  Map,
  UserRound,
  UsersRound,
} from 'lucide-react';
import { cn } from '../../lib/utils';

export type PrimaryPanel = 'character' | 'party' | 'bag' | 'quests' | 'map';

const rpgItems = [
  { id: 'character' as const, label: 'Hero', icon: UserRound },
  { id: 'party' as const, label: 'Party', icon: UsersRound },
  { id: 'bag' as const, label: 'Bag', icon: Backpack },
  { id: 'quests' as const, label: 'Journal', icon: BookOpenText },
  { id: 'map' as const, label: 'World', icon: Map },
];

const solItems = [
  { id: 'character' as const, label: 'Me', icon: UserRound },
  { id: 'party' as const, label: 'Bonds', icon: HeartHandshake },
  { id: 'bag' as const, label: 'Bag', icon: Backpack },
  { id: 'quests' as const, label: 'Life', icon: CalendarHeart },
  { id: 'map' as const, label: 'Town', icon: Map },
];

export function BottomNav({
  active,
  mode = 'rpg',
  readyQuestCount,
  activeQuestCount,
  heroPointBadge = 0,
  partyPointBadge = 0,
  onSelect,
}: {
  active: PrimaryPanel | null;
  mode?: 'rpg' | 'slice_of_life';
  readyQuestCount: number;
  activeQuestCount: number;
  heroPointBadge?: number;
  partyPointBadge?: number;
  onSelect: (panel: PrimaryPanel) => void;
}) {
  const isSol = mode === 'slice_of_life';
  const items = isSol ? solItems : rpgItems;
  return (
    <nav
      aria-label="Game panels"
      className={cn(
        'grid shrink-0 grid-cols-5 border-t px-1 pt-0.5',
        !isSol && 'border-white/[0.07] bg-[#0d1118]',
      )}
      style={
        isSol
          ? { background: 'var(--p-chrome)', borderColor: 'var(--p-line)' }
          : undefined
      }
    >
      {items.map(({ id, label, icon: Icon }) => {
        const selected = active === id;
        const notification = isSol
          ? 0
          : id === 'quests'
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
            className={cn(
              'pressable relative flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-t-xl text-[9px] font-bold tracking-wide',
              !isSol &&
                (selected
                  ? 'bg-amber-200/[0.055] text-amber-200'
                  : 'text-slate-500 hover:text-slate-300'),
            )}
            style={
              isSol
                ? {
                    color: selected ? 'var(--p-acc)' : 'var(--p-sub)',
                    background: selected ? 'var(--p-acc-soft)' : 'transparent',
                  }
                : undefined
            }
          >
            {selected && (
              <span
                className={cn(
                  'absolute top-0 h-0.5 w-6 rounded-full',
                  !isSol && 'bg-amber-200 shadow-[0_0_10px_rgba(240,207,139,0.4)]',
                )}
                style={isSol ? { background: 'var(--p-acc)' } : undefined}
              />
            )}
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
              {!isSol && id === 'quests' && notification === 0 && activeQuestCount > 0 && (
                <span className="absolute -right-1.5 -top-0.5 h-1.5 w-1.5 rounded-full bg-sky-400" />
              )}
            </span>
            {label}
          </button>
        );
      })}
    </nav>
  );
}
