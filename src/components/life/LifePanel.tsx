import { useState } from 'react';
import {
  Briefcase,
  Cake,
  CalendarDays,
  Camera,
  CheckCircle2,
  ClipboardList,
  Coins,
  Compass,
  Sparkles,
} from 'lucide-react';
import { MemoryAlbumPanel } from './MemoryAlbumPanel';
import { getSolWorldEvents, getSolWorldJobs } from '../../data/solTemplates';
import {
  getJobProgress,
  getRentDueAmount,
  getWeekNumber,
  previewJobShift,
} from '../../engine/jobs';
import { SEASON_LABELS, getSeasonForDay, getWeekdayForDay } from '../../engine/lifeClock';
import { ensureStampCard, getStampCount } from '../../engine/lifeEvents';
import { cn } from '../../lib/utils';
import { hapticTap } from '../../platform/haptics';
import { DrawerProps } from '../panels/types';

type LifeTab = 'jobs' | 'calendar' | 'errands' | 'album' | 'director';

export function LifePanel(
  props: DrawerProps & {
    onOpenEvent?: (eventId: string) => void;
    onStartDate?: (entityIds: string[], venueNodeId: string) => void;
  },
) {
  const { state, dispatch, onSwitchTab, onOpenEvent, onStartDate } = props;
  const [tab, setTab] = useState<LifeTab>('jobs');
  const lifeSim = state.lifeSim;
  if (!lifeSim) return null;

  const worldJobs = getSolWorldJobs(state);
  const worldEvents = getSolWorldEvents(state);
  const gold = state.currencies.gold ?? 0;
  const weekNum = getWeekNumber(lifeSim.day);
  const rent = lifeSim.rent;
  const dueNow = getRentDueAmount(state);
  const stampCard = ensureStampCard(state);
  const stampCount = getStampCount(stampCard);
  const errands = state.bounties ?? [];

  // Season grid days (14 or 28)
  const seasonStartDay = (Math.floor((lifeSim.day - 1) / lifeSim.config.seasonLength) * lifeSim.config.seasonLength) + 1;
  const seasonDays = Array.from({ length: lifeSim.config.seasonLength }, (_, i) => {
    const absDay = seasonStartDay + i;
    const { season, dayOfSeason } = getSeasonForDay(absDay, lifeSim.config.seasonLength);
    const weekday = getWeekdayForDay(absDay);
    const hasFestival = worldEvents.some(
      (e) => e.kind === 'festival' && e.season === season && e.dayOfSeason === dayOfSeason,
    );
    const birthdays = Object.values(state.entities).filter(
      (e) => !e.isPlayer && e.lifeProfile?.birthday?.season === season && e.lifeProfile?.birthday?.day === dayOfSeason,
    );
    const hasDate = (lifeSim.scheduledDates ?? []).some((d) => d.day === absDay && d.status === 'scheduled');
    return {
      absDay,
      dayOfSeason,
      weekday,
      isToday: absDay === lifeSim.day,
      rentDue: lifeSim.config.rentEnabled && weekday === 'Sun',
      hasFestival,
      birthdays,
      hasDate,
    };
  });

  return (
    <div className="space-y-3.5">
      {/* Segmented Tabs */}
      <div
        className="grid grid-cols-5 gap-1 rounded-xl border p-1"
        style={{ background: 'var(--p-soft)', borderColor: 'var(--p-line)' }}
      >
        {(
          [
            { id: 'jobs', label: 'Jobs', icon: Briefcase },
            { id: 'calendar', label: 'Cal', icon: CalendarDays },
            { id: 'errands', label: 'Errands', icon: ClipboardList },
            { id: 'album', label: 'Album', icon: Camera },
            { id: 'director', label: 'Info', icon: Compass },
          ] as const
        ).map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={cn(
              'pressable flex items-center justify-center gap-1 rounded-lg py-2 text-[10px] font-bold transition',
              tab === id ? 'sol-accent-btn shadow-xs' : '',
            )}
            style={tab === id ? undefined : { color: 'var(--p-sub)' }}
          >
            <Icon size={12} />
            <span>{label}</span>
          </button>
        ))}
      </div>

      {/* JOBS & BILLS */}
      {tab === 'jobs' && (
        <div className="space-y-3">
          {/* Rent card */}
          <section className="sol-card space-y-2 rounded-2xl p-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Coins size={15} style={{ color: 'var(--p-acc)' }} />
                <span className="sol-hand text-lg" style={{ color: 'var(--p-ink)' }}>
                  Weekly Rent · Week {weekNum}
                </span>
              </div>
              <span className="sol-chip rounded-full px-2 py-0.5 font-mono text-[10px] font-bold">
                {gold}¢ on hand
              </span>
            </div>

            {!lifeSim.config.rentEnabled ? (
              <p className="text-[11px]" style={{ color: 'var(--p-sub)' }}>
                Rent is turned <strong>Off</strong> (Cozy sandbox mode).
              </p>
            ) : (
              <>
                <div className="text-[11px]" style={{ color: 'var(--p-sub)' }}>
                  {dueNow > 0 ? (
                    <>
                      Amount due: <strong style={{ color: 'var(--p-ink)' }}>{dueNow}¢</strong> (auto-checks Sunday night).
                    </>
                  ) : (
                    <span className="font-bold" style={{ color: 'var(--p-ok)' }}>Paid up for Week {weekNum}!</span>
                  )}
                  {(rent?.overdueWeeks ?? 0) > 0 && (
                    <div className="mt-1 font-bold" style={{ color: 'var(--p-err)' }}>
                      Overdue ({rent?.overdueWeeks} week{rent?.overdueWeeks === 1 ? '' : 's'}) — no game-over. Take a shift or Harbor Loan below.
                    </div>
                  )}
                  {(rent?.loanBalance ?? 0) > 0 && (
                    <div className="mt-0.5 text-[10px]" style={{ color: 'var(--p-mute)' }}>
                      Harbor Loan balance: {rent?.loanBalance}¢ (interest-free)
                    </div>
                  )}
                </div>
                {dueNow > 0 && (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={gold < dueNow}
                      onClick={() => {
                        void hapticTap();
                        dispatch({ type: 'SOL_PAY_RENT', mode: 'pay' });
                      }}
                      className="sol-accent-btn pressable flex-1 rounded-xl py-2 text-[11px] font-bold disabled:opacity-40"
                    >
                      Pay Rent ({dueNow}¢)
                    </button>
                    {(rent?.overdueWeeks ?? 0) > 0 && (
                      <button
                        type="button"
                        onClick={() => dispatch({ type: 'SOL_PAY_RENT', mode: 'loan' })}
                        className="sol-chip pressable rounded-xl px-3 py-2 text-[10.5px] font-bold"
                      >
                        Harbor Loan
                      </button>
                    )}
                  </div>
                )}
              </>
            )}
          </section>

          {/* Job listings */}
          {worldJobs.length === 0 ? (
            <div className="sol-card rounded-2xl p-4 text-center text-xs" style={{ color: 'var(--p-sub)' }}>
              No shifts configured for {state.campaignName} yet.
            </div>
          ) : (
          worldJobs.map((job) => {
            const prog = getJobProgress(state, job.id);
            const preview = previewJobShift(state, job);
            return (
              <section key={job.id} className="sol-card space-y-2 rounded-2xl p-3.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <h4 className="sol-hand text-lg leading-5" style={{ color: 'var(--p-ink)' }}>
                        {job.title}
                      </h4>
                      <span className="sol-chip rounded-full px-1.5 py-px font-mono text-[9px] font-bold">
                        Lv {prog.level}
                      </span>
                      {prog.enrolled && (
                        <span className="sol-accent-pill rounded-full px-1.5 py-px text-[8.5px] font-bold">
                          Scheduled +20%
                        </span>
                      )}
                      {preview.synergyActive && (
                        <span className="sol-accent-pill inline-flex items-center gap-0.5 rounded-full px-1.5 py-px text-[8.5px] font-bold">
                          <Sparkles size={8} /> Synergy
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-[10.5px]" style={{ color: 'var(--p-sub)' }}>
                      {job.description}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5 text-[10px] font-bold">
                  <span className="sol-chip rounded-full px-2 py-0.5">
                    {preview.basePay}¢ + {preview.estimatedTipMin}–{preview.estimatedTipMax}¢ tip
                  </span>
                  <span className="sol-chip rounded-full px-2 py-0.5">
                    +{preview.xpGain} {job.statKey} XP
                  </span>
                  <span className="sol-chip rounded-full px-2 py-0.5">-{job.energyCost} En · 1 slot</span>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      void hapticTap();
                      dispatch({ type: 'SOL_WORK_SHIFT', jobId: job.id });
                    }}
                    className="sol-accent-btn pressable flex-1 rounded-xl py-2 text-[11px] font-bold"
                  >
                    Work Shift · 1 slot
                  </button>
                  <button
                    type="button"
                    onClick={() => dispatch({ type: 'SOL_ENROLL_SHIFT', jobId: job.id, enrolled: !prog.enrolled })}
                    className="sol-chip pressable rounded-xl px-3 py-2 text-[10px] font-bold"
                  >
                    {prog.enrolled ? 'Drop Sched' : 'Enroll +20%'}
                  </button>
                </div>
              </section>
            );
          })
          )}
        </div>
      )}

      {/* CALENDAR */}
      {tab === 'calendar' && (
        <section className="sol-card space-y-2.5 rounded-2xl p-3.5">
          <div className="flex items-center justify-between">
            <h4 className="sol-hand text-xl" style={{ color: 'var(--p-ink)' }}>
              {SEASON_LABELS[lifeSim.season]}
            </h4>
            <span className="text-[10px] font-bold" style={{ color: 'var(--p-sub)' }}>
              {lifeSim.config.seasonLength}-day season
            </span>
          </div>
          <div className="grid grid-cols-7 gap-1 text-center text-[9px] font-extrabold uppercase" style={{ color: 'var(--p-mute)' }}>
            {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, idx) => (
              <span key={idx}>{d}</span>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-1">
            {seasonDays.map((d) => (
              <div
                key={d.absDay}
                className={cn(
                  'flex h-12 flex-col items-center justify-between rounded-lg border p-1 text-[9.5px]',
                  d.isToday ? 'sol-accent-pill' : '',
                )}
                style={
                  d.isToday
                    ? undefined
                    : { background: 'var(--p-paper)', borderColor: 'var(--p-line)', color: 'var(--p-ink)' }
                }
              >
                <span className="font-mono font-bold leading-3">{d.dayOfSeason}</span>
                <div className="flex items-center gap-0.5">
                  {d.rentDue && <Coins size={9} style={{ color: 'var(--p-warn)' }} />}
                  {d.birthdays.length > 0 && <Cake size={9} style={{ color: 'var(--p-acc)' }} />}
                  {d.hasFestival && <Sparkles size={9} style={{ color: 'var(--p-ok)' }} />}
                  {d.hasDate && <span className="h-1.5 w-1.5 rounded-full" style={{ background: 'var(--p-info)' }} />}
                </div>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap gap-2 pt-1 text-[9.5px] font-semibold" style={{ color: 'var(--p-sub)' }}>
            <span className="inline-flex items-center gap-1"><Coins size={10} style={{ color: 'var(--p-warn)' }} /> Rent</span>
            <span className="inline-flex items-center gap-1"><Cake size={10} style={{ color: 'var(--p-acc)' }} /> Birthday</span>
            <span className="inline-flex items-center gap-1"><Sparkles size={10} style={{ color: 'var(--p-ok)' }} /> Festival</span>
            <span className="inline-flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full" style={{ background: 'var(--p-info)' }} /> Date</span>
          </div>

          {(lifeSim.scheduledDates ?? []).filter((d) => d.status === 'scheduled').length > 0 && (
            <div className="space-y-1.5 border-t pt-2.5" style={{ borderColor: 'var(--p-line)' }}>
              <div className="text-[10px] font-extrabold uppercase tracking-wider" style={{ color: 'var(--p-mute)' }}>
                Upcoming Dates &amp; Hangouts
              </div>
              {(lifeSim.scheduledDates ?? [])
                .filter((d) => d.status === 'scheduled')
                .map((d) => {
                  const hasConflict = (lifeSim.scheduledDates ?? []).some(
                    (o) => o.id !== d.id && o.status === 'scheduled' && o.day === d.day && o.slot === d.slot,
                  );
                  const npcName = state.entities[d.entityId]?.name ?? d.entityId;
                  return (
                    <div key={d.id} className="rounded-xl border px-2.5 py-2 text-[10.5px]" style={{ background: 'var(--p-paper)', borderColor: hasConflict ? '#E11D48' : 'var(--p-line)' }}>
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold" style={{ color: 'var(--p-ink)' }}>
                          {npcName} · Day {d.day} ({d.slot})
                        </span>
                        {hasConflict && (
                          <span className="rounded-full px-1.5 py-px text-[8.5px] font-bold" style={{ background: 'var(--p-err-bg)', color: 'var(--p-err)' }}>
                            Conflict!
                          </span>
                        )}
                      </div>
                      <div className="mt-1.5 flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            if (onStartDate) {
                              onStartDate([d.entityId], d.venueNodeId);
                            } else {
                              dispatch({ type: 'SOL_START_DATE', entityIds: [d.entityId], venueNodeId: d.venueNodeId, profileId: 'date' });
                              props.onClose?.();
                            }
                          }}
                          className="sol-accent-btn rounded-lg px-2 py-1 text-[9.5px] font-bold"
                        >
                          Start Now
                        </button>
                        <button
                          type="button"
                          onClick={() => dispatch({ type: 'SOL_CANCEL_DATE', dateId: d.id })}
                          className="sol-chip rounded-lg px-2 py-1 text-[9.5px] font-bold"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  );
                })}
            </div>
          )}
        </section>
      )}

      {/* ERRANDS */}
      {tab === 'errands' && (
        <div className="space-y-2">
          {errands.length === 0 ? (
            <div className="sol-card rounded-2xl p-5 text-center text-xs" style={{ color: 'var(--p-sub)' }}>
              All {state.campaignName} Bulletin Board errands cleared for now!
            </div>
          ) : (
            errands.map((errand) => (
              <div key={errand.id} className="sol-card space-y-1.5 rounded-2xl p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold" style={{ color: 'var(--p-ink)' }}>
                    {errand.title}
                  </span>
                  <span className="sol-chip rounded-full px-2 py-0.5 text-[9px] font-bold uppercase">
                    {errand.status === 'turned_in' ? 'Done' : errand.status}
                  </span>
                </div>
                <p className="text-[10.5px] leading-4" style={{ color: 'var(--p-sub)' }}>
                  {errand.description}
                </p>
                <div className="flex items-center justify-between gap-2 pt-1">
                  <span className="text-[10px] font-bold" style={{ color: 'var(--p-acc)' }}>
                    +{errand.rewardGold}¢ · +25 Bond ({errand.giverName ?? 'Town'})
                  </span>
                  {errand.status === 'available' && (
                    <button
                      type="button"
                      onClick={() => dispatch({ type: 'ACCEPT_BOUNTY', questId: errand.id })}
                      className="sol-accent-btn pressable rounded-lg px-2.5 py-1 text-[10px] font-bold"
                    >
                      Accept
                    </button>
                  )}
                  {errand.status === 'active' && (
                    <button
                      type="button"
                      onClick={() => dispatch({ type: 'SOL_COMPLETE_ERRAND', questId: errand.id })}
                      className="sol-accent-btn pressable rounded-lg px-2.5 py-1 text-[10px] font-bold"
                    >
                      Turn In
                    </button>
                  )}
                  {errand.status === 'turned_in' && (
                    <CheckCircle2 size={15} style={{ color: 'var(--p-acc)' }} />
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* MEMORY ALBUM */}
      {tab === 'album' && (
        <MemoryAlbumPanel
          state={state}
          pack={props.pack}
          onAttachCg={(memoryId, assetId) =>
            dispatch({ type: 'SOL_SET_MEMORY_CG', memoryId, assetId })
          }
        />
      )}

      {/* DIRECTOR / OVERVIEW */}
      {tab === 'director' && (
        <div className="space-y-2.5">
          <section className="sol-card space-y-2 rounded-2xl p-4">
            <h4 className="sol-hand text-xl" style={{ color: 'var(--p-ink)' }}>
              Week {weekNum} Snapshot
            </h4>
            <div className="grid grid-cols-2 gap-2 text-[11px] font-bold">
              <div className="sol-chip rounded-xl px-3 py-2">
                <div className="text-[9px] uppercase" style={{ color: 'var(--p-mute)' }}>Stamp Card</div>
                <div>{stampCount}/5 complete</div>
              </div>
              <div className="sol-chip rounded-xl px-3 py-2">
                <div className="text-[9px] uppercase" style={{ color: 'var(--p-mute)' }}>Rent</div>
                <div>{lifeSim.config.rentEnabled ? (dueNow > 0 ? `${dueNow}¢ due` : 'Paid') : 'Off'}</div>
              </div>
            </div>
            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => onSwitchTab('character')}
                className="sol-chip pressable flex-1 rounded-xl py-2 text-[11px] font-bold"
              >
                Open Me / Stamps
              </button>
              <button
                type="button"
                onClick={() => onSwitchTab('party')}
                className="sol-chip pressable flex-1 rounded-xl py-2 text-[11px] font-bold"
              >
                Open Bonds / Routes
              </button>
            </div>
          </section>

          {worldEvents.filter((e) => e.kind === 'festival' && e.season === lifeSim.season).map((fest) => (
            <div key={fest.id} className="sol-card flex items-center justify-between gap-2 rounded-2xl p-3 text-[11px]">
              <div>
                <div className="font-bold" style={{ color: 'var(--p-ink)' }}>{fest.title}</div>
                <div className="text-[10px]" style={{ color: 'var(--p-sub)' }}>
                  {SEASON_LABELS[fest.season!]} {fest.dayOfSeason}
                </div>
              </div>
              {fest.dayOfSeason === lifeSim.dayOfSeason && !(lifeSim.completedEventIds ?? []).includes(fest.id) && onOpenEvent && (
                <button
                  type="button"
                  onClick={() => onOpenEvent(fest.id)}
                  className="sol-accent-btn pressable rounded-lg px-2.5 py-1 text-[10px] font-bold"
                >
                  Attend!
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
