import { useState } from 'react';
import {
  ArrowLeft,
  Cake,
  CalendarDays,
  Coins,
  MapPin,
  MessageSquare,
  Sparkles,
  Users,
} from 'lucide-react';
import { SYSTEM_TOWN_ID } from '../../data/solPhonePings';
import { findWorldNode } from '../../engine';
import { SLOT_META } from '../../engine/lifeClock';
import { formatCalendarDayHeader, getUpcomingCalendarDays } from '../../engine/lifePhone';
import { getNpcLocationForSlot } from '../../engine/lifeSchedules';
import { getTierLabel } from '../../engine/relationships';
import { cn } from '../../lib/utils';
import { hapticTap } from '../../platform/haptics';
import { GameState, WorldPack } from '../../types/game';
import { BottomSheet } from '../ui/AppUI';

type PhoneTab = 'messages' | 'contacts' | 'calendar';

interface PhoneModalProps {
  open: boolean;
  state: GameState;
  pack: WorldPack;
  solTheme: 'cream' | 'lamp';
  onClose: () => void;
  onMarkRead: (entityId: string) => void;
  onReplyChoice: (entityId: string, messageId: string, choiceId: string) => void;
  onSendAiReply?: (entityId: string, text: string) => Promise<void> | void;
  aiBusy?: boolean;
  onOpenBonds: () => void;
}

export function PhoneModal({
  open,
  state,
  pack,
  solTheme,
  onClose,
  onMarkRead,
  onReplyChoice,
  onSendAiReply,
  aiBusy = false,
  onOpenBonds,
}: PhoneModalProps) {
  const [tab, setTab] = useState<PhoneTab>('messages');
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [freeReply, setFreeReply] = useState('');

  if (!open || !state.lifeSim) return null;
  const lifeSim = state.lifeSim;
  const phone = lifeSim.phone;
  const threads = Object.values(phone?.threads ?? {}).sort((a, b) => {
    if (b.lastActivityDay !== a.lastActivityDay) return b.lastActivityDay - a.lastActivityDay;
    const order = ['morning', 'afternoon', 'evening', 'night'];
    return order.indexOf(b.lastActivitySlot) - order.indexOf(a.lastActivitySlot);
  });

  const unreadTotal = threads.filter((t) => t.unread && !t.muted).length;
  const cast = Object.values(state.entities).filter((e) => !e.isPlayer && !e.relationship?.archived);
  const upcoming = getUpcomingCalendarDays(state, 7);

  const activeThread = activeThreadId ? phone?.threads[activeThreadId] : null;
  const activeNpc =
    activeThreadId && activeThreadId !== SYSTEM_TOWN_ID ? state.entities[activeThreadId] : null;

  function openThread(entityId: string) {
    setActiveThreadId(entityId);
    if (phone?.threads[entityId]?.unread) {
      onMarkRead(entityId);
    }
  }

  return (
    <div className={`sol-shell sol-theme-${solTheme}`}>
      <BottomSheet
        title="Phone"
        subtitle="0 slots · 0 Energy · Offline"
        onClose={() => {
          setActiveThreadId(null);
          onClose();
        }}
        tall
      >
        <div className="space-y-3">
          {/* Segmented Tabs */}
          <div
            className="grid grid-cols-3 gap-1 rounded-xl border p-1"
            style={{ background: 'var(--p-soft)', borderColor: 'var(--p-line)' }}
          >
            {(
              [
                { id: 'messages', label: 'Messages', icon: MessageSquare, badge: unreadTotal },
                { id: 'contacts', label: 'Contacts', icon: Users, badge: 0 },
                { id: 'calendar', label: 'Calendar', icon: CalendarDays, badge: 0 },
              ] as const
            ).map(({ id, label, icon: Icon, badge }) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setTab(id);
                  if (id !== 'messages') setActiveThreadId(null);
                }}
                className={cn(
                  'pressable relative flex items-center justify-center gap-1 rounded-lg py-2 text-[11px] font-bold transition',
                  tab === id ? 'sol-accent-btn shadow-xs' : '',
                )}
                style={tab === id ? undefined : { color: 'var(--p-sub)' }}
              >
                <Icon size={13} />
                <span>{label}</span>
                {badge > 0 && (
                  <span className="ml-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[9px] font-extrabold text-white">
                    {badge}
                  </span>
                )}
              </button>
            ))}
          </div>

          {/* Messages Tab */}
          {tab === 'messages' && !activeThread && (
            <div className="space-y-2">
              {threads.length === 0 ? (
                <div className="sol-card rounded-2xl p-6 text-center text-xs" style={{ color: 'var(--p-sub)' }}>
                  No messages yet. Meet residents around town and advance the day to get texts.
                </div>
              ) : (
                threads.map((thread) => {
                  const isSystem = thread.entityId === SYSTEM_TOWN_ID;
                  const npc = isSystem ? null : state.entities[thread.entityId];
                  const last = thread.messages.at(-1);
                  return (
                    <button
                      key={thread.entityId}
                      type="button"
                      onClick={() => openThread(thread.entityId)}
                      className="sol-card pressable flex w-full items-center gap-3 rounded-2xl p-3 text-left"
                    >
                      <span
                        className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-extrabold text-white"
                        style={{ background: isSystem ? 'var(--p-acc)' : npc?.accentColor ?? '#6b7280' }}
                      >
                        {isSystem ? state.campaignName.slice(0, 1).toUpperCase() : npc?.monogram ?? '?'}
                        {thread.unread && (
                          <span className="absolute -right-0.5 -top-0.5 h-3 w-3 rounded-full border-2 border-white bg-rose-500" />
                        )}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={cn('truncate text-xs', thread.unread ? 'font-extrabold' : 'font-bold')}
                            style={{ color: 'var(--p-ink)' }}
                          >
                            {isSystem ? state.campaignName : npc?.name ?? thread.entityId}
                          </span>
                          <span className="shrink-0 font-mono text-[9px]" style={{ color: 'var(--p-mute)' }}>
                            {last?.timestampLabel ?? ''}
                          </span>
                        </div>
                        <p className="mt-0.5 truncate text-[11px]" style={{ color: 'var(--p-sub)' }}>
                          {last?.sender === 'player' ? 'You: ' : ''}
                          {last?.text ?? ''}
                        </p>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          )}

          {/* Active Thread View */}
          {tab === 'messages' && activeThread && (
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setActiveThreadId(null)}
                  className="sol-chip pressable inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10.5px] font-bold"
                >
                  <ArrowLeft size={12} /> Threads
                </button>
                <span className="sol-hand truncate text-lg" style={{ color: 'var(--p-ink)' }}>
                  {activeThread.entityId === SYSTEM_TOWN_ID
                    ? state.campaignName
                    : activeNpc?.name ?? activeThread.entityId}
                </span>
              </div>

              <div
                className="space-y-2.5 rounded-2xl border p-3"
                style={{ background: 'var(--p-paper)', borderColor: 'var(--p-line)' }}
              >
                {activeThread.messages.map((msg) => {
                  const isPlayer = msg.sender === 'player';
                  const isSystem = msg.sender === 'system';
                  return (
                    <div key={msg.id} className={cn('space-y-1.5', isPlayer && 'flex flex-col items-end')}>
                      <div
                        className={cn(
                          'max-w-[88%] rounded-2xl px-3 py-2 text-xs leading-5',
                          isSystem && 'w-full max-w-full border text-[11px]',
                        )}
                        style={
                          isPlayer
                            ? { background: 'var(--p-acc)', color: '#fff' }
                            : isSystem
                              ? { background: 'var(--p-soft)', borderColor: 'var(--p-line)', color: 'var(--p-ink)' }
                              : { background: 'var(--p-card)', border: '1px solid var(--p-line)', color: 'var(--p-ink)' }
                        }
                      >
                        {msg.text}
                      </div>
                      <span className="px-1 font-mono text-[8.5px]" style={{ color: 'var(--p-mute)' }}>
                        {msg.timestampLabel}
                      </span>

                      {msg.choices && !msg.answered && (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {msg.choices.map((choice) => (
                            <button
                              key={choice.id}
                              type="button"
                              onClick={() => {
                                void hapticTap();
                                onReplyChoice(activeThread.entityId, msg.id, choice.id);
                              }}
                              className="sol-accent-pill pressable rounded-xl border px-3 py-1.5 text-[11px] font-bold"
                            >
                              {choice.label}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {onSendAiReply && activeThread.entityId !== SYSTEM_TOWN_ID && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!freeReply.trim() || aiBusy) return;
                    const text = freeReply.trim();
                    setFreeReply('');
                    void onSendAiReply(activeThread.entityId, text);
                  }}
                  className="flex gap-1.5"
                >
                  <input
                    value={freeReply}
                    onChange={(e) => setFreeReply(e.target.value)}
                    disabled={aiBusy}
                    placeholder="Free-text reply (isolated call)…"
                    className="min-h-10 flex-1 rounded-xl border px-3 text-xs"
                    style={{ background: 'var(--p-card)', borderColor: 'var(--p-line)', color: 'var(--p-ink)' }}
                  />
                  <button
                    type="submit"
                    disabled={!freeReply.trim() || aiBusy}
                    className="sol-accent-btn pressable rounded-xl px-3 text-xs font-bold disabled:opacity-40"
                  >
                    {aiBusy ? '…' : 'Send'}
                  </button>
                </form>
              )}
            </div>
          )}

          {/* Contacts Tab */}
          {tab === 'contacts' && (
            <div className="space-y-2">
              {cast.map((npc) => {
                const rel = npc.relationship;
                const tier = rel?.tier ?? 0;
                const canSeeLoc = Boolean(rel?.met && tier >= 1);
                const locId = canSeeLoc ? getNpcLocationForSlot(npc, lifeSim.day, lifeSim.slot) : undefined;
                const locName = locId ? findWorldNode(pack, state, locId)?.name ?? locId : undefined;
                const hasThread = Boolean(phone?.threads[npc.id]);
                return (
                  <div key={npc.id} className="sol-card flex items-center gap-3 rounded-2xl p-3">
                    <span
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-extrabold text-white"
                      style={{ background: npc.accentColor, opacity: rel?.met ? 1 : 0.6 }}
                    >
                      {npc.monogram}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-xs font-bold" style={{ color: 'var(--p-ink)' }}>
                          {npc.name}
                        </span>
                        <span className="sol-chip rounded-full px-1.5 py-px text-[9px] font-bold">
                          {rel?.met ? getTierLabel(tier, rel.status) : 'Unmet'}
                        </span>
                      </div>
                      <div className="mt-0.5 flex items-center gap-1 truncate text-[10.5px]" style={{ color: 'var(--p-sub)' }}>
                        <MapPin size={10} />
                        {canSeeLoc && locName
                          ? `At ${locName}`
                          : rel?.met
                            ? 'Reach Tier 1 for live location'
                            : 'Say hello in town first'}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      {hasThread && (
                        <button
                          type="button"
                          onClick={() => {
                            setTab('messages');
                            openThread(npc.id);
                          }}
                          className="sol-chip pressable rounded-lg px-2 py-1.5 text-[10px] font-bold"
                        >
                          Chat
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenBonds();
                        }}
                        className="sol-accent-pill pressable rounded-lg px-2 py-1.5 text-[10px] font-bold"
                      >
                        Bonds
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Calendar Tab */}
          {tab === 'calendar' && (
            <div className="space-y-2">
              {upcoming.map((d) => (
                <div
                  key={d.day}
                  className="sol-card rounded-2xl p-3"
                  style={d.isToday ? { borderColor: 'var(--p-acc)' } : undefined}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="sol-hand text-base leading-5" style={{ color: 'var(--p-ink)' }}>
                      {formatCalendarDayHeader(d)}
                    </span>
                    {d.isToday && (
                      <span className="sol-accent-pill rounded-full px-2 py-0.5 text-[9px] font-bold uppercase">
                        Today
                      </span>
                    )}
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-1.5 text-[10px] font-bold">
                    {d.rentDue && (
                      <span
                        className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5"
                        style={{ background: 'var(--p-warn-bg)', borderColor: 'var(--p-warn-line)', color: 'var(--p-warn)' }}
                      >
                        <Coins size={10} /> Rent due ({lifeSim.config.weeklyRent}¢)
                      </span>
                    )}
                    {d.birthdays.map((b) => (
                      <span key={b.id} className="sol-accent-pill inline-flex items-center gap-1 rounded-full px-2 py-0.5">
                        <Cake size={10} /> {b.name}’s Birthday
                      </span>
                    ))}
                    {d.dates.map((dt) => {
                      const npcName = state.entities[dt.entityId]?.name ?? dt.entityId;
                      const venue = findWorldNode(pack, state, dt.venueNodeId)?.name ?? dt.venueNodeId;
                      return (
                        <span
                          key={dt.id}
                          className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5"
                          style={{ background: 'var(--p-info-bg)', borderColor: 'var(--p-info-line)', color: 'var(--p-info)' }}
                        >
                          <Sparkles size={10} /> {dt.kind === 'date' ? 'Date' : 'Hangout'}: {npcName} @ {venue} ({SLOT_META[dt.slot].label})
                        </span>
                      );
                    })}
                    {!d.rentDue && d.birthdays.length === 0 && d.dates.length === 0 && (
                      <span className="font-normal" style={{ color: 'var(--p-mute)' }}>
                        Open day
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </BottomSheet>
    </div>
  );
}
