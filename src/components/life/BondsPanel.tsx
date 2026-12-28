import { useState } from 'react';
import {
  ArrowLeft,
  Cake,
  CalendarClock,
  Flame,
  Gift,
  Heart,
  MapPin,
  MessageCircleHeart,
  ShieldCheck,
  Sparkles,
  UserPlus,
} from 'lucide-react';
import { getSolWorldEvents } from '../../data/solTemplates';
import { findWorldNode, getItemDef } from '../../engine';
import { canBeIntimate } from '../../engine/intimacyGate';
import {
  FINISH_PREF_OPTIONS,
  PREFERRED_TEMPO_OPTIONS,
  SEX_HABIT_PRESETS,
  SEX_ROLE_OPTIONS,
} from '../../engine/explicitCommands';
import { SEASON_LABELS } from '../../engine/lifeClock';
import type { FinishPref, PreferredTempo, SexRoleTag } from '../../types/lifeSim';
import { getNpcLocationForSlot, getNpcScheduleRows, hasSynergy } from '../../engine/lifeSchedules';
import {
  BOND_THRESHOLDS,
  getNextThreshold,
  getSameGiftMultiplier,
  getTierLabel,
  isNpcBirthday,
  MAX_BOND,
  TIER_PERKS,
} from '../../engine/relationships';
import { cn, percent } from '../../lib/utils';
import { hapticAlert, hapticTap } from '../../platform/haptics';
import { DrawerProps } from '../panels/types';
import { AffectionToastData } from './AdviseModal';
import { EventFlowchart } from './EventFlowchart';

const TILT_CLASSES = ['sol-pin-a', 'sol-pin-b', 'sol-pin-c', 'sol-pin-d'];

export function BondsPanel(
  props: DrawerProps & {
    onOpenAdvise?: (npcId: string) => void;
    onToast?: (toast: AffectionToastData) => void;
    onOpenEvent?: (eventId: string) => void;
    onStartDate?: (entityIds: string[], venueNodeId: string) => void;
  },
) {
  const { state, pack, dispatch, onOpenAdvise, onToast, onFastTravel, onOpenEvent, onStartDate, onClose } = props;
  const lifeSim = state.lifeSim;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [giftPickerOpen, setGiftPickerOpen] = useState(false);
  const [showNewContact, setShowNewContact] = useState(false);
  const [newName, setNewName] = useState('');
  const [newTrope, setNewTrope] = useState('');
  const [newAge, setNewAge] = useState('24');
  const [showArchived, setShowArchived] = useState(false);
  const [extraPartnerIds, setExtraPartnerIds] = useState<string[]>([]);

  if (!lifeSim) return null;

  const cast = Object.values(state.entities).filter((e) => !e.isPlayer && (showArchived || !e.relationship?.archived));
  const ambientHere = findWorldNode(pack, state, state.currentNodeId)?.ambientNpcs ?? [];
  const selected = selectedId ? state.entities[selectedId] : null;
  const giftableEntries = state.inventory
    .map((entry) => ({ entry, item: getItemDef(pack, entry.itemId) }))
    .filter((x): x is { entry: typeof state.inventory[number]; item: NonNullable<ReturnType<typeof getItemDef>> } => Boolean(x.item && x.item.giftable !== false));

  if (selected) {
    const rel = selected.relationship;
    const tier = rel?.tier ?? 0;
    const bond = rel?.bond ?? 0;
    const nextThreshold = getNextThreshold(tier);
    const tierFloor = BOND_THRESHOLDS[tier];
    const barPct =
      nextThreshold === null ? 100 : percent(bond - tierFloor, Math.max(1, nextThreshold - tierFloor));
    const statusLabel = getTierLabel(tier, rel?.status);
    const bdayToday = isNpcBirthday(selected, lifeSim);
    const hereNow = getNpcLocationForSlot(selected, lifeSim.day, lifeSim.slot);
    const venueNode = hereNow ? findWorldNode(pack, state, hereNow) : undefined;
    const atSameVenue = hereNow === state.currentNodeId;
    const scheduleRows = getNpcScheduleRows(selected);
    const discoveredMatrix = rel?.discoveredMatrix ?? {};
    const matrixEntries = Object.entries(discoveredMatrix);
    const needsHangoutForT3 = tier === 2 && bond >= BOND_THRESHOLDS[3] - 1 && (rel?.hangoutsCompleted ?? 0) < 1;

    return (
      <div className="space-y-3.5">
        <button
          type="button"
          onClick={() => {
            setGiftPickerOpen(false);
            setExtraPartnerIds([]);
            setSelectedId(null);
          }}
          className="sol-chip pressable inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-bold"
        >
          <ArrowLeft size={12} /> All Bonds
        </button>

        {/* Character Sheet Header */}
        <section className="sol-card rounded-2xl p-4">
          <div className="flex items-start gap-3">
            <span
              className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl text-2xl font-extrabold text-white shadow-sm"
              style={{ background: selected.accentColor }}
            >
              {selected.monogram}
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <h3 className="sol-hand truncate text-2xl leading-6" style={{ color: 'var(--p-ink)' }}>
                  {selected.name}
                </h3>
                {hasSynergy(selected) && (
                  <span className="sol-accent-pill inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[9px] font-bold">
                    <Sparkles size={9} /> Synergy
                  </span>
                )}
              </div>
              <div className="mt-1 flex flex-wrap gap-1 text-[10px] font-bold">
                <span className="sol-chip rounded-full px-2 py-0.5">
                  Age {selected.lifeProfile?.age ?? selected.age} · {selected.pronouns}
                </span>
                <span
                  className={cn(
                    'rounded-full px-2 py-0.5',
                    rel?.status === 'tense' ? 'border' : 'sol-accent-pill',
                  )}
                  style={
                    rel?.status === 'tense'
                      ? { background: 'var(--p-err-bg)', borderColor: 'var(--p-err-line)', color: 'var(--p-err)' }
                      : undefined
                  }
                >
                  {rel?.met ? statusLabel : 'Unmet'}
                </span>
                {selected.lifeProfile?.birthday && (
                  <span className="sol-chip inline-flex items-center gap-1 rounded-full px-2 py-0.5">
                    <Cake size={9} />
                    {SEASON_LABELS[selected.lifeProfile.birthday.season]} {selected.lifeProfile.birthday.day}
                  </span>
                )}
              </div>
              {selected.lifeProfile?.occupation && (
                <div className="mt-1 text-[10.5px] font-semibold" style={{ color: 'var(--p-sub)' }}>
                  {selected.lifeProfile.occupation}
                </div>
              )}
            </div>
          </div>

          <p className="mt-2.5 text-xs leading-5" style={{ color: 'var(--p-sub)' }}>
            {selected.blurb}
          </p>

          {/* Live venue row */}
          {venueNode && (
            <div className="mt-3 flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-[11px]" style={{ background: 'var(--p-soft)', borderColor: 'var(--p-line)' }}>
              <span className="inline-flex min-w-0 items-center gap-1.5 font-semibold" style={{ color: 'var(--p-ink)' }}>
                <MapPin size={12} style={{ color: 'var(--p-acc)' }} />
                <span className="truncate">Now at {venueNode.name}</span>
              </span>
              {!atSameVenue && onFastTravel && (
                <button
                  type="button"
                  onClick={() => onFastTravel(venueNode.id)}
                  className="shrink-0 font-bold underline"
                  style={{ color: 'var(--p-acc)' }}
                >
                  Walk over
                </button>
              )}
            </div>
          )}

          {/* Unified Bond Progress */}
          <div className="mt-3">
            <div className="flex items-center justify-between text-[11px] font-bold">
              <span style={{ color: 'var(--p-ink)' }}>
                Tier {tier} · {statusLabel}
              </span>
              <span className="font-mono text-[10px]" style={{ color: 'var(--p-sub)' }}>
                {bond}/{nextThreshold ?? MAX_BOND} Bond
              </span>
            </div>
            <div className="mt-1 h-2.5 overflow-hidden rounded-full border" style={{ background: 'var(--p-soft)', borderColor: 'var(--p-line)' }}>
              <div
                className="h-full rounded-full transition-[width]"
                style={{ width: `${Math.max(3, barPct)}%`, background: 'var(--p-acc)' }}
              />
            </div>
            <div className="mt-1 text-[10px]" style={{ color: 'var(--p-sub)' }}>
              {TIER_PERKS[tier]}
            </div>
          </div>

          {needsHangoutForT3 && (
            <div
              className="mt-2 rounded-xl border px-3 py-2 text-[10.5px] font-semibold"
              style={{ background: 'var(--p-warn-bg)', borderColor: 'var(--p-warn-line)', color: 'var(--p-ink)' }}
            >
              Complete at least 1 hangout or date with {selected.name} below to unlock Tier 3!
            </div>
          )}

          {rel?.status === 'tense' && rel.tensionReason && (
            <div
              className="mt-2 rounded-xl border px-3 py-2 text-[10.5px] font-semibold"
              style={{ background: 'var(--p-err-bg)', borderColor: 'var(--p-err-line)', color: 'var(--p-err)' }}
            >
              {rel.tensionReason}
            </div>
          )}

          {bdayToday && (
            <div className="sol-accent-pill mt-2 rounded-xl px-3 py-1.5 text-[11px] font-bold">
              <Cake size={12} className="mr-1 inline" /> Birthday today! Positive gifts earn <strong>×3 Bond</strong>.
            </div>
          )}

          {rel?.ready && (
            <button
              type="button"
              onClick={() => {
                void hapticAlert('success');
                dispatch({ type: 'SOL_ADVANCE_READY_TIER', entityId: selected.id });
                onToast?.({ id: Date.now(), label: `${selected.name} · Tier ${tier + 1}!`, tone: 'positive' });
              }}
              className="sol-accent-btn pressable mt-3 inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-xl text-xs font-bold"
            >
              <Sparkles size={14} /> READY! Complete Tier {tier + 1} Milestone
            </button>
          )}
        </section>

        {/* Actions */}
        <section className="sol-card space-y-2.5 rounded-2xl p-3.5">
          {!rel?.met ? (
            <button
              type="button"
              onClick={() => {
                void hapticTap();
                dispatch({ type: 'SOL_CHECK_SYNC_AMBIENT', entityId: selected.id });
                onToast?.({ id: Date.now(), label: `Met ${selected.name}!`, tone: 'neutral' });
              }}
              className="sol-accent-btn pressable inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-xl text-xs font-bold"
            >
              <UserPlus size={14} /> Introduce Yourself &amp; Pin to Bonds
            </button>
          ) : (
            <div className="space-y-2">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={Boolean(rel.dailyAdviseDone)}
                  onClick={() => onOpenAdvise?.(selected.id)}
                  className="sol-chip pressable inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl text-[11px] font-bold disabled:opacity-45"
                >
                  <MessageCircleHeart size={13} style={{ color: 'var(--p-acc)' }} />
                  {rel.dailyAdviseDone ? 'Advised today' : 'Advise · 0 slot'}
                </button>
                <button
                  type="button"
                  disabled={Boolean(rel.dailyGiftGiven)}
                  onClick={() => setGiftPickerOpen((o) => !o)}
                  className="sol-chip pressable inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl text-[11px] font-bold disabled:opacity-45"
                >
                  <Gift size={13} style={{ color: 'var(--p-acc)' }} />
                  {rel.dailyGiftGiven ? 'Gifted today' : 'Give Gift · 0 slot'}
                </button>
              </div>
              {rel.status !== 'tense' && (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      void hapticTap();
                      const venue = hereNow ?? state.currentNodeId;
                      if (onStartDate) {
                        onStartDate([selected.id], venue);
                      } else {
                        dispatch({
                          type: 'SOL_START_DATE',
                          entityIds: [selected.id],
                          venueNodeId: venue,
                          profileId: 'date',
                        });
                        onClose?.();
                      }
                    }}
                    className="sol-accent-btn pressable inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl text-[11px] font-bold"
                  >
                    <Heart size={13} /> Hang Out / Date
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      void hapticTap();
                      const nextDay = lifeSim.slot === 'night' ? lifeSim.day + 1 : lifeSim.day;
                      const nextSlot = lifeSim.slot === 'night' ? 'evening' : lifeSim.slot === 'evening' ? 'night' : 'evening';
                      dispatch({
                        type: 'SOL_SCHEDULE_DATE',
                        entityId: selected.id,
                        venueNodeId: selected.lifeProfile?.favoriteDateSpot ?? hereNow ?? state.currentNodeId,
                        day: nextDay,
                        slot: nextSlot,
                        kind: tier >= 1 ? 'date' : 'hangout',
                      });
                    }}
                    className="sol-chip pressable inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl text-[11px] font-bold"
                  >
                    <CalendarClock size={13} style={{ color: 'var(--p-acc)' }} /> Schedule Plan
                  </button>
                </div>
              )}
            </div>
          )}

          {rel?.status === 'tense' && (
            <button
              type="button"
              onClick={() => {
                void hapticTap();
                dispatch({ type: 'SOL_APOLOGIZE', entityId: selected.id });
                onToast?.({ id: Date.now(), label: 'Cleared Tension', sub: '+15 Bond base', tone: 'positive' });
              }}
              className="sol-accent-btn pressable inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-xl text-xs font-bold"
            >
              <Heart size={13} /> Apologize / Talk It Out · 1 slot
            </button>
          )}

          {giftPickerOpen && !rel?.dailyGiftGiven && (
            <div className="space-y-1.5 rounded-xl border p-2.5" style={{ background: 'var(--p-paper)', borderColor: 'var(--p-line)' }}>
              <div className="text-[10px] font-extrabold uppercase tracking-wider" style={{ color: 'var(--p-mute)' }}>
                Pick a gift from your tote
              </div>
              {giftableEntries.length === 0 ? (
                <p className="text-[11px]" style={{ color: 'var(--p-sub)' }}>
                  No giftable items in your tote yet. Visit a local shop or cafe in {state.campaignName}.
                </p>
              ) : (
                giftableEntries.map(({ entry, item }) => {
                  const knownTag = (item.lifeTags ?? []).find((t) => t.toLowerCase() in discoveredMatrix);
                  const knownReaction = knownTag ? discoveredMatrix[knownTag.toLowerCase()] : undefined;
                  const fatigue = rel ? getSameGiftMultiplier(rel, item.id, lifeSim.day) : { multiplier: 1 };
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        void hapticTap();
                        dispatch({ type: 'SOL_GIVE_GIFT', entityId: selected.id, itemId: item.id });
                        setGiftPickerOpen(false);
                        onToast?.({ id: Date.now(), label: `Gifted ${item.name}`, sub: selected.name, tone: 'positive' });
                      }}
                      className="sol-card pressable flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-xs font-bold" style={{ color: 'var(--p-ink)' }}>
                          {item.name} <span className="font-mono text-[10px]" style={{ color: 'var(--p-mute)' }}>×{entry.qty}</span>
                        </div>
                        <div className="flex flex-wrap gap-1 text-[9px] font-bold">
                          {knownReaction && (
                            <span className="sol-accent-pill rounded-full px-1.5 uppercase">
                              {knownReaction}
                            </span>
                          )}
                          {fatigue.multiplier < 1 && (
                            <span
                              className="rounded-full px-1.5"
                              style={{ background: 'var(--p-warn-bg)', color: 'var(--p-warn)' }}
                            >
                              Repeat {Math.round(fatigue.multiplier * 100)}%
                            </span>
                          )}
                        </div>
                      </div>
                      <Gift size={13} style={{ color: 'var(--p-acc)' }} />
                    </button>
                  );
                })
              )}
            </div>
          )}

          {/* Tier 3+ Relationship Gate */}
          {rel?.met && tier >= 3 && rel.status !== 'tense' && (
            <div className="space-y-1.5 border-t pt-2.5" style={{ borderColor: 'var(--p-line)' }}>
              <div className="flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wider" style={{ color: 'var(--p-mute)' }}>
                <ShieldCheck size={11} /> Relationship Gate (Tier 3+)
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  disabled={rel.status === 'dating' || rel.status === 'partner'}
                  onClick={() => dispatch({ type: 'SOL_CONFESS', entityId: selected.id })}
                  className="sol-accent-btn pressable rounded-xl px-2 py-2 text-[10.5px] font-bold disabled:opacity-40"
                >
                  Confess
                </button>
                <button
                  type="button"
                  disabled={rel.status === 'qpp'}
                  onClick={() => dispatch({ type: 'SOL_SET_QPP', entityId: selected.id })}
                  className="sol-chip pressable rounded-xl px-2 py-2 text-[10.5px] font-bold disabled:opacity-40"
                >
                  Ask QPP
                </button>
                  <button
                    type="button"
                    disabled={rel.status === 'platonic'}
                    onClick={() => dispatch({ type: 'SOL_STAY_PLATONIC', entityId: selected.id })}
                    className="sol-chip pressable rounded-xl px-2 py-2 text-[10.5px] font-bold disabled:opacity-40"
                  >
                    Stay Friends
                  </button>
                </div>
                {lifeSim.config.contentMode === 'explicit' && canBeIntimate(selected, state).allowed && (() => {
                  const isPoly = lifeSim.config.relationshipModel === 'polyamorous';
                  const otherEligible = isPoly
                    ? Object.values(state.entities).filter(
                        (e) =>
                          !e.isPlayer &&
                          e.id !== selected.id &&
                          !e.relationship?.archived &&
                          canBeIntimate(e, state).allowed,
                      )
                    : [];
                  const selectedExtras = extraPartnerIds.filter((id) =>
                    otherEligible.some((e) => e.id === id),
                  );
                  return (
                    <div className="space-y-1.5">
                      {otherEligible.length > 0 && (
                        <div
                          className="space-y-1 rounded-xl border px-2.5 py-2"
                          style={{ background: 'var(--p-paper)', borderColor: 'var(--p-line)' }}
                        >
                          <div className="text-[9.5px] font-extrabold uppercase tracking-wider" style={{ color: 'var(--p-mute)' }}>
                            Invite extra partner(s) (poly)
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {otherEligible.map((other) => {
                              const picked = selectedExtras.includes(other.id);
                              return (
                                <button
                                  key={other.id}
                                  type="button"
                                  aria-pressed={picked}
                                  onClick={() =>
                                    setExtraPartnerIds((prev) =>
                                      prev.includes(other.id)
                                        ? prev.filter((id) => id !== other.id)
                                        : [...prev, other.id],
                                    )
                                  }
                                  className={cn(
                                    'pressable rounded-full px-2.5 py-1 text-[10px] font-bold',
                                    picked ? 'sol-accent-pill' : 'sol-chip',
                                  )}
                                >
                                  {picked ? '✓ ' : '+ '}
                                  {other.name.split(' ')[0]}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          void hapticTap();
                          dispatch({
                            type: 'SOL_BEGIN_EXPLICIT_SCENE',
                            partnerIds: [selected.id, ...selectedExtras],
                          });
                          setExtraPartnerIds([]);
                          onClose?.();
                        }}
                        className="pressable inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-xl border border-rose-400/50 bg-rose-700/90 text-[11px] font-bold text-rose-50"
                      >
                        <Flame size={13} />{' '}
                        {selectedExtras.length > 0
                          ? `Start Explicit Scene (${selectedExtras.length + 1} partners)`
                          : 'Start Explicit Scene'}
                      </button>
                    </div>
                  );
                })()}
              </div>
            )}
        </section>

        {/* Preferences / Kinks Discovery Notebook & Contrast Reveal (explicit mode & eligible/seen only) */}
        {lifeSim.config.contentMode === 'explicit' &&
          tier >= 3 &&
          (canBeIntimate(selected, state).allowed || Boolean(rel?.hasExplicitScene)) && (
          <section className="sol-card space-y-2.5 rounded-2xl p-3.5">
            <h4 className="flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-[0.16em]" style={{ color: 'var(--p-mute)' }}>
              <Flame size={12} style={{ color: 'var(--p-acc)' }} /> Preferences / Kinks
            </h4>
            {(() => {
              const discTurnOns = rel?.discoveredTurnOns ?? [];
              const discKinks = rel?.discoveredKinks ?? [];
              const discSpots = rel?.discoveredSensitiveSpots ?? [];
              const discDislikes = rel?.discoveredDislikes ?? [];
              const hasAnyDisc =
                discTurnOns.length > 0 ||
                discKinks.length > 0 ||
                discSpots.length > 0 ||
                discDislikes.length > 0 ||
                Boolean(rel?.discoveredTempo);
              if (!hasAnyDisc) {
                return (
                  <p className="text-[11px]" style={{ color: 'var(--p-sub)' }}>
                    Try different acts, tempos, or aftercare pillow talk to uncover {selected.name}’s turn-ons, kinks, sensitive spots, and dislikes.
                  </p>
                );
              }
              return (
                <div className="flex flex-wrap gap-1.5">
                  {rel?.discoveredTempo && selected.lifeProfile?.preferredTempo && (
                    <span className="sol-accent-pill rounded-full px-2 py-0.5 text-[10px] font-bold capitalize">
                      Tempo: {selected.lifeProfile.preferredTempo}
                    </span>
                  )}
                  {discTurnOns.map((t) => (
                    <span key={`to_${t}`} className="sol-accent-pill rounded-full px-2 py-0.5 text-[10px] font-bold">
                      ★ {t.replace(/_/g, ' ')}
                    </span>
                  ))}
                  {discKinks.map((t) => (
                    <span
                      key={`kk_${t}`}
                      className="rounded-full border px-2 py-0.5 text-[10px] font-bold"
                      style={{ background: 'var(--p-warn-bg)', borderColor: 'var(--p-warn-line)', color: 'var(--p-warn)' }}
                    >
                      Kink: {t.replace(/_/g, ' ')}
                    </span>
                  ))}
                  {discSpots.map((t) => (
                    <span
                      key={`sp_${t}`}
                      className="rounded-full border px-2 py-0.5 text-[10px] font-bold"
                      style={{ background: 'var(--p-ok-bg)', borderColor: 'var(--p-ok-line)', color: 'var(--p-ok)' }}
                    >
                      Spot: {t.replace(/_/g, ' ')}
                    </span>
                  ))}
                  {discDislikes.map((t) => (
                    <span
                      key={`dl_${t}`}
                      className="rounded-full border px-2 py-0.5 text-[10px] font-bold"
                      style={{ background: 'var(--p-err-bg)', borderColor: 'var(--p-err-line)', color: 'var(--p-err)' }}
                    >
                      Dislike: {t.replace(/_/g, ' ')}
                    </span>
                  ))}
                </div>
              );
            })()}

            {/* Contrast Reveal: hidden until first explicit scene, editable afterward */}
            {!rel?.hasExplicitScene ? (
              <p className="border-t pt-2 text-[10.5px] italic" style={{ borderColor: 'var(--p-line)', color: 'var(--p-mute)' }}>
                Sex personality details stay hidden until your first explicit scene with {selected.name}.
              </p>
            ) : (
              <div className="space-y-2 border-t pt-2.5" style={{ borderColor: 'var(--p-line)' }}>
                <div className="text-[9.5px] font-extrabold uppercase tracking-wider" style={{ color: 'var(--p-mute)' }}>
                  Sex Personality (Editable)
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  <select
                    aria-label="Sex role"
                    value={selected.lifeProfile?.sexRole ?? 'switch'}
                    onChange={(e) =>
                      dispatch({
                        type: 'SOL_UPDATE_SEX_PROFILE',
                        entityId: selected.id,
                        patch: { sexRole: e.target.value as SexRoleTag },
                      })
                    }
                    className="rounded-lg border px-1.5 py-1 text-[10px]"
                    style={{ background: 'var(--p-paper)', borderColor: 'var(--p-line)', color: 'var(--p-ink)' }}
                  >
                    {SEX_ROLE_OPTIONS.map((o) => (
                      <option key={o.id} value={o.id}>{o.label}</option>
                    ))}
                  </select>
                  <select
                    aria-label="Preferred tempo"
                    value={selected.lifeProfile?.preferredTempo ?? 'any'}
                    onChange={(e) =>
                      dispatch({
                        type: 'SOL_UPDATE_SEX_PROFILE',
                        entityId: selected.id,
                        patch: { preferredTempo: e.target.value as PreferredTempo },
                      })
                    }
                    className="rounded-lg border px-1.5 py-1 text-[10px]"
                    style={{ background: 'var(--p-paper)', borderColor: 'var(--p-line)', color: 'var(--p-ink)' }}
                  >
                    {PREFERRED_TEMPO_OPTIONS.map((o) => (
                      <option key={o.id} value={o.id}>{o.label}</option>
                    ))}
                  </select>
                  <select
                    aria-label="Finish preference"
                    value={selected.lifeProfile?.finishPref ?? 'any'}
                    onChange={(e) =>
                      dispatch({
                        type: 'SOL_UPDATE_SEX_PROFILE',
                        entityId: selected.id,
                        patch: { finishPref: e.target.value as FinishPref },
                      })
                    }
                    className="rounded-lg border px-1.5 py-1 text-[10px]"
                    style={{ background: 'var(--p-paper)', borderColor: 'var(--p-line)', color: 'var(--p-ink)' }}
                  >
                    {FINISH_PREF_OPTIONS.map((o) => (
                      <option key={o.id} value={o.id}>{o.label}</option>
                    ))}
                  </select>
                </div>
                <input
                  value={selected.lifeProfile?.bedsideVoice ?? ''}
                  onChange={(e) =>
                    dispatch({
                      type: 'SOL_UPDATE_SEX_PROFILE',
                      entityId: selected.id,
                      patch: { bedsideVoice: e.target.value },
                    })
                  }
                  placeholder="Bedside voice (1 short factual line)"
                  className="h-8 w-full rounded-lg border px-2 text-[10.5px]"
                  style={{ background: 'var(--p-paper)', borderColor: 'var(--p-line)', color: 'var(--p-ink)' }}
                />
                <input
                  value={selected.lifeProfile?.anatomy ?? ''}
                  onChange={(e) =>
                    dispatch({
                      type: 'SOL_UPDATE_SEX_PROFILE',
                      entityId: selected.id,
                      patch: { anatomy: e.target.value },
                    })
                  }
                  placeholder="Anatomy / body note (optional fact-sheet line)"
                  className="h-8 w-full rounded-lg border px-2 text-[10.5px]"
                  style={{ background: 'var(--p-paper)', borderColor: 'var(--p-line)', color: 'var(--p-ink)' }}
                />
                <div className="flex flex-wrap gap-1">
                  {SEX_HABIT_PRESETS.slice(0, 8).map((habit) => {
                    const active = (selected.lifeProfile?.sexHabits ?? []).includes(habit);
                    return (
                      <button
                        key={habit}
                        type="button"
                        onClick={() => {
                          const cur = selected.lifeProfile?.sexHabits ?? [];
                          const next = active ? cur.filter((h) => h !== habit) : [...cur, habit];
                          dispatch({
                            type: 'SOL_UPDATE_SEX_PROFILE',
                            entityId: selected.id,
                            patch: { sexHabits: next },
                          });
                        }}
                        className={cn(
                          'rounded-full px-2 py-0.5 text-[9px] font-bold',
                          active ? 'sol-accent-pill' : 'sol-chip',
                        )}
                      >
                        {habit.replace(/_/g, ' ')}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </section>
        )}

        {/* Gift Notebook */}
        <section className="sol-card rounded-2xl p-3.5">
          <h4 className="mb-2 text-[10px] font-extrabold uppercase tracking-[0.16em]" style={{ color: 'var(--p-mute)' }}>
            Gift Notebook
          </h4>
          {matrixEntries.length === 0 ? (
            <p className="text-[11px]" style={{ color: 'var(--p-sub)' }}>
              Give gifts to discover {selected.name}’s Loved, Liked, Disliked, and Hated tags automatically.
            </p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {matrixEntries.map(([tag, reaction]) => (
                <span
                  key={tag}
                  className={cn(
                    'rounded-full border px-2 py-0.5 text-[10px] font-bold capitalize',
                    reaction === 'loved' && 'sol-accent-pill',
                  )}
                  style={
                    reaction === 'liked'
                      ? { background: 'var(--p-ok-bg)', borderColor: 'var(--p-ok-line)', color: 'var(--p-ok)' }
                      : reaction === 'disliked' || reaction === 'hated'
                        ? { background: 'var(--p-err-bg)', borderColor: 'var(--p-err-line)', color: 'var(--p-err)' }
                        : undefined
                  }
                >
                  {reaction}: #{tag}
                </span>
              ))}
            </div>
          )}
        </section>

        {/* 4-Slot Schedule Table */}
        <section className="sol-card rounded-2xl p-3.5">
          <div className="mb-2 flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-[0.16em]" style={{ color: 'var(--p-mute)' }}>
            <CalendarClock size={12} /> 4-Slot Schedule
          </div>
          <div className="space-y-1.5 text-[10.5px]">
            {scheduleRows.map((row) => {
              const wd = row.weekdayNodeId ? findWorldNode(pack, state, row.weekdayNodeId)?.name ?? row.weekdayNodeId : '—';
              const we = row.weekendNodeId ? findWorldNode(pack, state, row.weekendNodeId)?.name ?? row.weekendNodeId : '—';
              return (
                <div key={row.slot} className="grid grid-cols-[62px_1fr_1fr] items-center gap-1.5 border-b pb-1 last:border-b-0 last:pb-0" style={{ borderColor: 'var(--p-line)' }}>
                  <span className="font-bold" style={{ color: 'var(--p-ink)' }}>{row.label}</span>
                  <span className="truncate" style={{ color: 'var(--p-sub)' }}>WD: {wd}</span>
                  <span className="truncate" style={{ color: 'var(--p-sub)' }}>WE: {we}</span>
                </div>
              );
            })}
          </div>
        </section>

        {/* Route Flowchart */}
        <EventFlowchart
          entityId={selected.id}
          state={state}
          events={getSolWorldEvents(state)}
          onTriggerEvent={onOpenEvent}
        />

        {/* Milestones */}
        <section className="sol-card rounded-2xl p-3.5">
          <h4 className="mb-2 text-[10px] font-extrabold uppercase tracking-[0.16em]" style={{ color: 'var(--p-mute)' }}>
            Milestones
          </h4>
          {(rel?.milestones ?? []).length === 0 ? (
            <p className="text-[11px]" style={{ color: 'var(--p-sub)' }}>No milestones logged yet.</p>
          ) : (
            <ul className="space-y-1 text-[11px]" style={{ color: 'var(--p-ink)' }}>
              {(rel?.milestones ?? []).map((m) => (
                <li key={m.id} className="flex items-center justify-between gap-2">
                  <span>• {m.label}</span>
                  <span className="font-mono text-[9.5px]" style={{ color: 'var(--p-mute)' }}>Day {m.day}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <button
          type="button"
          onClick={() => {
            dispatch({ type: 'SOL_ARCHIVE_NPC', entityId: selected.id, archived: !rel?.archived });
            setSelectedId(null);
          }}
          className="sol-chip pressable w-full rounded-xl py-2 text-[10.5px] font-bold"
        >
          {rel?.archived ? 'Restore Contact to Bonds' : 'Archive / Hide from Bonds'}
        </button>
      </div>
    );
  }

  return (
    <div className="sol-cork-board -mx-4 -my-4 min-h-full space-y-3 px-4 py-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="sol-hand text-2xl leading-6 text-white drop-shadow-xs">Bonds Corkboard</h3>
          <p className="text-[10.5px] font-semibold text-white/85">
            {lifeSim.weekday} · Tap any polaroid for gifts, Advise, dates, or routes.
          </p>
        </div>
        <div className="flex gap-1">
          <button
            type="button"
            onClick={() => setShowArchived((s) => !s)}
            className="rounded-lg bg-black/25 px-2 py-1 text-[9.5px] font-bold text-white"
          >
            {showArchived ? 'Hide Arch.' : 'Archived'}
          </button>
          <button
            type="button"
            onClick={() => setShowNewContact((s) => !s)}
            className="sol-accent-btn rounded-lg px-2.5 py-1 text-[10px] font-bold"
          >
            + New Contact
          </button>
        </div>
      </div>

      {showNewContact && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!newName.trim()) return;
            dispatch({
              type: 'SOL_ADD_CUSTOM_CONTACT',
              name: newName.trim(),
              trope: newTrope.trim() || 'Friendly local',
              age: newAge,
              homeNodeId: state.currentNodeId,
            });
            setNewName('');
            setNewTrope('');
            setShowNewContact(false);
          }}
          className="sol-card space-y-2 rounded-2xl p-3"
        >
          <div className="text-[10px] font-extrabold uppercase" style={{ color: 'var(--p-mute)' }}>
            New Contact (18+ required)
          </div>
          <div className="grid grid-cols-[1fr_70px] gap-2">
            <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Name" className="min-h-9 rounded-lg border px-2.5 text-xs" style={{ background: 'var(--p-paper)', borderColor: 'var(--p-line)', color: 'var(--p-ink)' }} />
            <input type="number" min={18} max={120} value={newAge} onChange={(e) => setNewAge(e.target.value)} className="min-h-9 rounded-lg border px-2 text-xs" style={{ background: 'var(--p-paper)', borderColor: 'var(--p-line)', color: 'var(--p-ink)' }} />
          </div>
          <input value={newTrope} onChange={(e) => setNewTrope(e.target.value)} placeholder="1-line vibe (e.g. night-shift baker who loves vinyl)" className="min-h-9 w-full rounded-lg border px-2.5 text-xs" style={{ background: 'var(--p-paper)', borderColor: 'var(--p-line)', color: 'var(--p-ink)' }} />
          <button type="submit" className="sol-accent-btn w-full rounded-xl py-2 text-[11px] font-bold">
            Add to Bonds
          </button>
        </form>
      )}

      {ambientHere.length > 0 && (
        <div className="sol-card space-y-1.5 rounded-2xl p-3">
          <div className="text-[10px] font-extrabold uppercase" style={{ color: 'var(--p-mute)' }}>
            Ambient Extras Here — + Add to Bonds
          </div>
          {ambientHere.map((amb) => (
            <div key={amb.id} className="flex items-center justify-between gap-2 text-[11px]">
              <span className="truncate font-semibold" style={{ color: 'var(--p-ink)' }}>
                {amb.name}
              </span>
              <button
                type="button"
                onClick={() =>
                  dispatch({
                    type: 'SOL_PROMOTE_AMBIENT_NPC',
                    ambientId: amb.id,
                    options: { age: amb.profile?.age ?? '', homeNodeId: state.currentNodeId },
                  })
                }
                className="sol-accent-btn rounded-lg px-2 py-1 text-[9.5px] font-bold"
              >
                + Add to Bonds
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="grid grid-cols-2 gap-3">
        {cast.map((npc, idx) => {
          const rel = npc.relationship;
          const tier = rel?.tier ?? 0;
          const synergy = hasSynergy(npc);
          const locId = getNpcLocationForSlot(npc, lifeSim.day, lifeSim.slot);
          const locName = locId ? findWorldNode(pack, state, locId)?.name ?? locId : 'Around town';
          const status = getTierLabel(tier, rel?.status);
          return (
            <button
              key={npc.id}
              type="button"
              onClick={() => setSelectedId(npc.id)}
              className={cn(
                'sol-card pressable relative rounded-xl p-2.5 text-left transition',
                TILT_CLASSES[idx % TILT_CLASSES.length],
              )}
            >
              {rel?.ready && (
                <span className="sol-accent-btn absolute -right-1.5 -top-2 rounded-md px-1.5 py-0.5 text-[8.5px] font-extrabold uppercase tracking-wider shadow-sm">
                  READY!
                </span>
              )}
              {!rel?.ready && synergy && (
                <span className="sol-accent-pill absolute -right-1.5 -top-2 inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[8.5px] font-extrabold shadow-sm">
                  <Sparkles size={8} /> Synergy
                </span>
              )}
              <div
                className="flex h-16 items-center justify-center rounded-lg text-2xl font-extrabold text-white"
                style={{
                  background: npc.accentColor,
                  opacity: rel?.met ? 1 : 0.65,
                }}
              >
                {npc.monogram}
              </div>
              <div className="sol-hand mt-1.5 truncate text-lg leading-5" style={{ color: 'var(--p-ink)' }}>
                {npc.name}
              </div>
              <div className="flex items-center justify-between text-[9.5px] font-bold" style={{ color: 'var(--p-sub)' }}>
                <span>{rel?.met ? status : 'Unmet'}</span>
                <span className="font-mono">T{tier}</span>
              </div>
              <div className="mt-1 flex items-center gap-1">
                {Array.from({ length: 5 }, (_, i) => (
                  <Heart
                    key={i}
                    size={9}
                    style={{ color: i < tier ? 'var(--p-acc)' : 'var(--p-line)' }}
                    fill={i < tier ? 'var(--p-acc)' : 'none'}
                  />
                ))}
              </div>
              <div className="mt-1.5 flex items-center gap-1 truncate text-[9px] font-semibold" style={{ color: 'var(--p-mute)' }}>
                <MapPin size={9} />
                <span className="truncate">{locName}</span>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
