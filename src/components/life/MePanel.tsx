import { useState } from 'react';
import {
  ArrowRight,
  Backpack,
  CalendarHeart,
  Check,
  Coins,
  MapPin,
  ShoppingBag,
  Sparkles,
  UserRound,
  UsersRound,
} from 'lucide-react';
import { findWorldNode, getAllWorldNodes, getItemDef, getItemPrice } from '../../engine';
import {
  CONDITION_META,
  LIFE_STAT_KEYS,
  SEASON_LABELS,
  SLOT_META,
  WEATHER_LABELS,
} from '../../engine/lifeClock';
import {
  createCustomPronouns,
  formatPronounLabel,
  LIFE_STATS_META,
  PRONOUN_PRESETS,
  validateAdultAge,
} from '../../engine/lifeProfile';
import { getNpcsAtVenue, hasSynergy } from '../../engine/lifeSchedules';
import { cn } from '../../lib/utils';
import { PronounPreset } from '../../types/lifeSim';
import { DrawerProps } from '../panels/types';
import { WeeklyStampCard } from './WeeklyStampCard';

export function MePanel(props: DrawerProps) {
  const { state, dispatch } = props;
  const lifeSim = state.lifeSim;
  const player = state.partyIds.map((id) => state.entities[id]).find((e) => e?.isPlayer);
  const profile = player?.lifeProfile;

  const [ageDraft, setAgeDraft] = useState(String(profile?.age ?? 23));
  const [preset, setPreset] = useState<PronounPreset>(profile?.pronouns.preset ?? 'they/them');
  const [customSub, setCustomSub] = useState(profile?.pronouns.sub ?? 'they');
  const [customObj, setCustomObj] = useState(profile?.pronouns.obj ?? 'them');
  const [customPos, setCustomPos] = useState(profile?.pronouns.pos ?? 'theirs');
  const [customPosAdj, setCustomPosAdj] = useState(profile?.pronouns.posAdj ?? 'their');
  const [customRef, setCustomRef] = useState(profile?.pronouns.ref ?? 'themself');
  const [customPlural, setCustomPlural] = useState(Boolean(profile?.pronouns.pluralVerb));
  const [outfitDraft, setOutfitDraft] = useState(profile?.outfitStyle ?? 'casual');
  const [error, setError] = useState<string | null>(null);
  const [savedToast, setSavedToast] = useState(false);

  if (!player || !lifeSim) {
    return (
      <div className="sol-card rounded-2xl p-4 text-xs" style={{ color: 'var(--p-sub)' }}>
        No Slice of Life profile loaded yet.
      </div>
    );
  }

  function handleSaveProfile() {
    if (!player) return;
    const ageRes = validateAdultAge(ageDraft);
    if (!ageRes.ok) {
      setError(ageRes.error);
      setSavedToast(false);
      return;
    }
    const nextPronouns =
      preset === 'custom'
        ? createCustomPronouns({
            sub: customSub,
            obj: customObj,
            pos: customPos,
            posAdj: customPosAdj,
            ref: customRef,
            pluralVerb: customPlural,
          })
        : { ...PRONOUN_PRESETS[preset] };

    setError(null);
    dispatch({
      type: 'SOL_UPDATE_PROFILE',
      entityId: player.id,
      patch: {
        age: ageRes.age,
        pronouns: nextPronouns,
        outfitStyle: outfitDraft.trim() || 'casual',
      },
    });
    setSavedToast(true);
    setTimeout(() => setSavedToast(false), 1800);
  }

  const cond = CONDITION_META[lifeSim.condition];

  return (
    <div className="sol-dotted-paper -mx-4 -my-4 min-h-full space-y-4 px-4 py-4">
      {/* Profile identity card */}
      <section className="sol-card rounded-2xl p-4">
        <div className="flex items-start gap-3">
          <span
            className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl text-2xl font-bold text-white shadow-sm"
            style={{ background: player.accentColor }}
          >
            {player.monogram}
          </span>
          <div className="min-w-0 flex-1">
            <h3 className="sol-hand truncate text-2xl leading-6" style={{ color: 'var(--p-ink)' }}>
              {player.name}
            </h3>
            {lifeSim.activeTitle && (
              <div className="mt-0.5 text-[10px] font-bold" style={{ color: 'var(--p-acc)' }}>
                “{lifeSim.activeTitle}”
              </div>
            )}
            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px] font-bold">
              <span className="sol-chip rounded-full px-2 py-0.5">
                Age {profile?.age ?? player.age ?? '—'} (18+)
              </span>
              <span className="sol-chip rounded-full px-2 py-0.5">
                {profile ? formatPronounLabel(profile.pronouns) : player.pronouns ?? 'they/them'}
              </span>
              <span className="sol-accent-pill rounded-full px-2 py-0.5">{cond.label}</span>
            </div>
            <p className="mt-1.5 text-[11px] leading-4" style={{ color: 'var(--p-sub)' }}>
              {SEASON_LABELS[lifeSim.season]} {lifeSim.dayOfSeason} · {lifeSim.weekday} ·{' '}
              {SLOT_META[lifeSim.slot].label} · {WEATHER_LABELS[lifeSim.weather]}
            </p>
          </div>
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2 text-center text-[11px] font-bold">
          <div className="sol-chip rounded-xl px-2 py-2">
            <div className="text-[9px] uppercase tracking-wider" style={{ color: 'var(--p-mute)' }}>
              Energy
            </div>
            <div className="mt-0.5 font-mono text-sm" style={{ color: 'var(--p-ink)' }}>
              {lifeSim.energy}/{lifeSim.maxEnergy}
            </div>
          </div>
          <div className="sol-chip rounded-xl px-2 py-2">
            <div className="text-[9px] uppercase tracking-wider" style={{ color: 'var(--p-mute)' }}>
              Mood
            </div>
            <div className="mt-0.5 font-mono text-sm" style={{ color: 'var(--p-ink)' }}>
              {lifeSim.mood}/100
            </div>
          </div>
        </div>
      </section>

      {/* 5 Life Stats */}
      <section className="sol-card rounded-2xl p-4">
        <div className="mb-2.5 flex items-center justify-between">
          <h4 className="text-[10px] font-extrabold uppercase tracking-[0.16em]" style={{ color: 'var(--p-mute)' }}>
            Life Stats
          </h4>
          <span className="text-[10px]" style={{ color: 'var(--p-sub)' }}>
            Jobs, training &amp; hangouts grow these
          </span>
        </div>
        <div className="space-y-2.5">
          {LIFE_STAT_KEYS.map((key) => {
            const meta = LIFE_STATS_META[key];
            const stat = lifeSim.stats[key];
            const pct = Math.min(100, Math.max(0, stat.xp % 100));
            return (
              <div key={key}>
                <div className="flex items-baseline justify-between gap-2 text-xs">
                  <span className="font-bold" style={{ color: 'var(--p-ink)' }}>
                    {meta.label}{' '}
                    <span className="font-mono text-[9.5px]" style={{ color: 'var(--p-mute)' }}>
                      Lv {stat.level}
                    </span>
                  </span>
                  <span className="truncate text-[10px]" style={{ color: 'var(--p-sub)' }}>
                    {meta.description}
                  </span>
                </div>
                <div
                  className="mt-1 h-2 overflow-hidden rounded-full border"
                  style={{ background: 'var(--p-soft)', borderColor: 'var(--p-line)' }}
                >
                  <div
                    className="h-full rounded-full transition-[width]"
                    style={{ width: `${Math.max(4, pct)}%`, background: meta.color }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Weekly Stamp Card */}
      <WeeklyStampCard
        state={state}
        onClaim={() => dispatch({ type: 'SOL_CLAIM_STAMP_REWARD' })}
      />

      {/* Titles & Keepsakes (Stage 5B) */}
      {((lifeSim.earnedTitles?.length ?? 0) > 0 || (lifeSim.keepsakes?.length ?? 0) > 0) && (
        <section className="sol-card space-y-2 rounded-2xl p-4">
          <h4 className="text-[10px] font-extrabold uppercase tracking-[0.16em]" style={{ color: 'var(--p-mute)' }}>
            Titles &amp; Keepsakes
          </h4>
          {(lifeSim.earnedTitles?.length ?? 0) > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {(lifeSim.earnedTitles ?? []).map((title) => (
                <button
                  key={title}
                  type="button"
                  onClick={() => dispatch({ type: 'SOL_SET_ACTIVE_TITLE', title })}
                  className={cn(
                    'pressable rounded-full border px-2.5 py-1 text-[10px] font-bold',
                    lifeSim.activeTitle === title ? 'sol-accent-pill' : 'sol-chip',
                  )}
                >
                  {title}
                </button>
              ))}
            </div>
          )}
          {(lifeSim.keepsakes?.length ?? 0) > 0 && (
            <ul className="space-y-1 text-[11px]" style={{ color: 'var(--p-sub)' }}>
              {(lifeSim.keepsakes ?? []).map((ks) => (
                <li key={ks.id}>
                  <strong style={{ color: 'var(--p-ink)' }}>{ks.name}</strong> — {ks.description}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {/* Inclusive Profile Editor */}
      <section className="sol-card space-y-3 rounded-2xl p-4">
        <div className="flex items-center gap-1.5">
          <UserRound size={14} style={{ color: 'var(--p-acc)' }} />
          <h4 className="text-[10px] font-extrabold uppercase tracking-[0.16em]" style={{ color: 'var(--p-mute)' }}>
            Identity &amp; Pronouns
          </h4>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <label className="block">
            <span className="mb-1 block text-[10px] font-bold" style={{ color: 'var(--p-sub)' }}>
              Age (18+ required)
            </span>
            <input
              type="number"
              min={18}
              max={120}
              value={ageDraft}
              onChange={(e) => setAgeDraft(e.target.value)}
              className="min-h-10 w-full rounded-xl border px-3 text-xs font-semibold"
              style={{
                background: 'var(--p-paper)',
                borderColor: 'var(--p-line)',
                color: 'var(--p-ink)',
              }}
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-[10px] font-bold" style={{ color: 'var(--p-sub)' }}>
              Outfit tag
            </span>
            <select
              value={outfitDraft}
              onChange={(e) => setOutfitDraft(e.target.value)}
              className="min-h-10 w-full rounded-xl border px-2.5 text-xs font-semibold capitalize"
              style={{
                background: 'var(--p-paper)',
                borderColor: 'var(--p-line)',
                color: 'var(--p-ink)',
              }}
            >
              {['casual', 'cozy', 'sharp', 'cute', 'sporty', 'formal'].map((style) => (
                <option key={style} value={style}>
                  {style}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div>
          <span className="mb-1.5 block text-[10px] font-bold" style={{ color: 'var(--p-sub)' }}>
            Pronouns
          </span>
          <div className="flex flex-wrap gap-1.5">
            {(['she/her', 'he/him', 'they/them', 'she/they', 'he/they', 'custom'] as const).map(
              (option) => (
                <button
                  key={option}
                  type="button"
                  onClick={() => setPreset(option)}
                  className={cn(
                    'pressable rounded-lg border px-2.5 py-1.5 text-[11px] font-bold',
                    preset === option ? 'sol-accent-pill' : 'sol-chip',
                  )}
                >
                  {option}
                </button>
              ),
            )}
          </div>
        </div>

        {preset === 'custom' && (
          <div className="grid grid-cols-2 gap-2 rounded-xl border p-2.5" style={{ borderColor: 'var(--p-line)' }}>
            <input value={customSub} onChange={(e) => setCustomSub(e.target.value)} placeholder="sub (ze)" className="min-h-9 rounded-lg border px-2 text-xs" style={{ background: 'var(--p-paper)', borderColor: 'var(--p-line)', color: 'var(--p-ink)' }} />
            <input value={customObj} onChange={(e) => setCustomObj(e.target.value)} placeholder="obj (zir)" className="min-h-9 rounded-lg border px-2 text-xs" style={{ background: 'var(--p-paper)', borderColor: 'var(--p-line)', color: 'var(--p-ink)' }} />
            <input value={customPosAdj} onChange={(e) => setCustomPosAdj(e.target.value)} placeholder="posAdj (zir)" className="min-h-9 rounded-lg border px-2 text-xs" style={{ background: 'var(--p-paper)', borderColor: 'var(--p-line)', color: 'var(--p-ink)' }} />
            <input value={customPos} onChange={(e) => setCustomPos(e.target.value)} placeholder="pos (zirs)" className="min-h-9 rounded-lg border px-2 text-xs" style={{ background: 'var(--p-paper)', borderColor: 'var(--p-line)', color: 'var(--p-ink)' }} />
            <input value={customRef} onChange={(e) => setCustomRef(e.target.value)} placeholder="ref (zirself)" className="min-h-9 rounded-lg border px-2 text-xs" style={{ background: 'var(--p-paper)', borderColor: 'var(--p-line)', color: 'var(--p-ink)' }} />
            <label className="flex items-center gap-1.5 text-[11px] font-semibold" style={{ color: 'var(--p-sub)' }}>
              <input type="checkbox" checked={customPlural} onChange={(e) => setCustomPlural(e.target.checked)} />
              Plural verb
            </label>
          </div>
        )}

        {error && (
          <div
            className="rounded-xl border px-3 py-2 text-[11px] font-semibold"
            style={{ background: 'var(--p-err-bg)', borderColor: 'var(--p-err-line)', color: 'var(--p-err)' }}
          >
            {error}
          </div>
        )}

        <button
          type="button"
          onClick={handleSaveProfile}
          className="sol-accent-btn pressable inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-xl text-xs font-bold"
        >
          <Check size={14} />
          {savedToast ? 'Saved profile' : 'Save profile'}
        </button>
      </section>

      {/* Read-only World Rules Card */}
      <section className="sol-card space-y-1.5 rounded-2xl p-4 text-[11px]">
        <div className="mb-1 flex items-center gap-1.5">
          <Sparkles size={13} style={{ color: 'var(--p-acc)' }} />
          <h4 className="text-[10px] font-extrabold uppercase tracking-[0.16em]" style={{ color: 'var(--p-mute)' }}>
            World Settings
          </h4>
        </div>
        <RuleRow label="Season length" value={`${lifeSim.config.seasonLength} days`} />
        <RuleRow
          label="Rent"
          value={lifeSim.config.rentEnabled ? `${lifeSim.config.weeklyRent}¢ / Sun` : 'Off (cozy)'}
        />
        <RuleRow label="Pairings" value={lifeSim.config.pairingMode.replace('_', ' ')} />
        <RuleRow label="Relationships" value={lifeSim.config.relationshipModel} />
        <RuleRow label="Bond pace" value={lifeSim.config.bondPace.replace('_', ' ')} />
        <RuleRow
          label="Speech format"
          value={
            lifeSim.config.speechLanguage === 'romaji_en'
              ? `Hepburn (${lifeSim.config.longVowelStyle})`
              : 'English'
          }
        />
        <RuleRow label="Content mode" value={lifeSim.config.contentMode} />
        <label className="flex items-center justify-between gap-2 pt-1 text-[11px]">
          <span style={{ color: 'var(--p-sub)' }}>Show Vibe Hints (Advise)</span>
          <input
            type="checkbox"
            checked={lifeSim.config.showVibeHints !== false}
            onChange={(e) =>
              dispatch({ type: 'SOL_SET_VIBE_HINTS', enabled: e.target.checked })
            }
          />
        </label>
      </section>
    </div>
  );
}

function RuleRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-2 border-b pb-1 last:border-b-0 last:pb-0" style={{ borderColor: 'var(--p-line)' }}>
      <span style={{ color: 'var(--p-sub)' }}>{label}</span>
      <span className="font-bold capitalize" style={{ color: 'var(--p-ink)' }}>
        {value}
      </span>
    </div>
  );
}

export function SolBondsPlaceholder({ state }: { state: DrawerProps['state'] }) {
  const cast = Object.values(state.entities).filter((e) => !e.isPlayer);
  return (
    <div className="space-y-3">
      <div className="sol-card rounded-2xl p-4" style={{ background: 'var(--p-cork)' }}>
        <div className="mb-2 flex items-center gap-2 text-white">
          <UsersRound size={15} />
          <span className="sol-hand text-xl">Harborlight Residents</span>
        </div>
        <p className="text-[11px] leading-4 text-white/90">
          Bond tiers, Gift Matrix, Confession gates, and live 4-slot schedules unlock in <strong>Stage 2</strong>.
        </p>
      </div>
      <div className="grid grid-cols-2 gap-2.5">
        {cast.map((npc) => (
          <div key={npc.id} className="sol-card rounded-xl p-3">
            <div className="flex items-center gap-2">
              <span
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-extrabold text-white"
                style={{ background: npc.accentColor }}
              >
                {npc.monogram}
              </span>
              <div className="min-w-0">
                <div className="sol-hand truncate text-base leading-4" style={{ color: 'var(--p-ink)' }}>
                  {npc.name}
                </div>
                <div className="text-[9.5px] font-bold" style={{ color: 'var(--p-sub)' }}>
                  Age {npc.lifeProfile?.age ?? npc.age} · {npc.pronouns}
                </div>
              </div>
            </div>
            <p className="mt-2 line-clamp-3 text-[10.5px] leading-4" style={{ color: 'var(--p-sub)' }}>
              {npc.blurb}
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}

export function SolLifePlaceholder({ state }: { state: DrawerProps['state'] }) {
  const lifeSim = state.lifeSim;
  return (
    <div className="space-y-3">
      <div className="sol-card rounded-2xl p-4">
        <div className="flex items-center gap-2" style={{ color: 'var(--p-acc)' }}>
          <CalendarHeart size={16} />
          <h3 className="sol-hand text-xl" style={{ color: 'var(--p-ink)' }}>
            Daily Planner
          </h3>
        </div>
        <p className="mt-1.5 text-xs leading-5" style={{ color: 'var(--p-sub)' }}>
          Jobs, Sunday rent ({lifeSim?.config.rentEnabled ? `${lifeSim.config.weeklyRent}¢` : 'off'}), Bulletin Board errands, festivals, and the Weekly Stamp Card unlock in <strong>Stage 4</strong>.
        </p>
      </div>
      {lifeSim && (
        <div className="sol-card grid grid-cols-2 gap-2 rounded-2xl p-4 text-xs">
          <div>
            <div className="text-[9.5px] font-bold uppercase" style={{ color: 'var(--p-mute)' }}>
              Today
            </div>
            <div className="sol-hand text-lg" style={{ color: 'var(--p-ink)' }}>
              {lifeSim.weekday} · {SEASON_LABELS[lifeSim.season]} {lifeSim.dayOfSeason}
            </div>
          </div>
          <div>
            <div className="text-[9.5px] font-bold uppercase" style={{ color: 'var(--p-mute)' }}>
              Weather
            </div>
            <div className="sol-hand text-lg" style={{ color: 'var(--p-ink)' }}>
              {WEATHER_LABELS[lifeSim.weather]}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function SolBagPanel(props: DrawerProps) {
  const { state, pack, ruleset, dispatch } = props;
  const node = findWorldNode(pack, state, state.currentNodeId);
  const shopStock = state.shopStock[state.currentNodeId] ?? [];

  return (
    <div className="space-y-4">
      <div className="sol-card flex items-center gap-3 rounded-2xl p-3.5">
        <span className="sol-chip flex h-10 w-10 items-center justify-center rounded-xl">
          <Coins size={17} style={{ color: 'var(--p-acc)' }} />
        </span>
        <div className="flex-1">
          <div className="text-[9px] font-extrabold uppercase tracking-wider" style={{ color: 'var(--p-mute)' }}>
            Pocket funds
          </div>
          <div className="sol-hand text-xl leading-6" style={{ color: 'var(--p-ink)' }}>
            {state.currencies.gold ?? 0}¢
          </div>
        </div>
        <span className="sol-chip rounded-full px-2.5 py-0.5 text-[10px] font-bold">
          {state.inventory.reduce((s, entry) => s + entry.qty, 0)} items
        </span>
      </div>

      <section className="space-y-2">
        <h4 className="flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-[0.16em]" style={{ color: 'var(--p-mute)' }}>
          <Backpack size={12} /> Everyday Tote
        </h4>
        {state.inventory.length === 0 ? (
          <div className="sol-card rounded-2xl p-5 text-center text-xs" style={{ color: 'var(--p-sub)' }}>
            Your tote bag is empty.
          </div>
        ) : (
          state.inventory.map((entry) => {
            const item = getItemDef(pack, entry.itemId);
            if (!item) return null;
            return (
              <div key={entry.itemId} className="sol-card rounded-2xl p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold" style={{ color: 'var(--p-ink)' }}>
                    {item.name}
                  </span>
                  <span className="sol-chip rounded-full px-2 py-0.5 text-[10px] font-bold">
                    ×{entry.qty}
                  </span>
                </div>
                <p className="mt-1 text-[11px] leading-4" style={{ color: 'var(--p-sub)' }}>
                  {item.description}
                </p>
                <div className="mt-2 flex flex-wrap gap-1">
                  {item.giftable && <span className="sol-accent-pill rounded-full px-2 py-0.5 text-[9px] font-bold">Gift</span>}
                  {item.outfitStyle && <span className="sol-chip rounded-full px-2 py-0.5 text-[9px] font-bold capitalize">Outfit · {item.outfitStyle}</span>}
                  {item.energyRestore ? <span className="sol-chip rounded-full px-2 py-0.5 text-[9px] font-bold">+{item.energyRestore} En</span> : null}
                  {item.moodRestore ? <span className="sol-chip rounded-full px-2 py-0.5 text-[9px] font-bold">+{item.moodRestore} Mood</span> : null}
                  {item.lifeTags?.map((tag) => (
                    <span key={tag} className="sol-chip rounded-full px-2 py-0.5 text-[9px] font-semibold">
                      #{tag}
                    </span>
                  ))}
                </div>
                {(item.energyRestore || item.moodRestore) ? (
                  <button
                    type="button"
                    onClick={() => dispatch({ type: 'SOL_USE_SNACK', itemId: item.id })}
                    className="sol-accent-btn pressable mt-2 rounded-xl px-3 py-1.5 text-[10.5px] font-bold"
                  >
                    Have {item.name.split(' ').at(-1)} ({item.energyRestore ? `+${item.energyRestore} En` : ''}{item.energyRestore && item.moodRestore ? ' · ' : ''}{item.moodRestore ? `+${item.moodRestore} Mood` : ''})
                  </button>
                ) : null}
                {item.outfitStyle ? (
                  <button
                    type="button"
                    onClick={() => dispatch({ type: 'SOL_EQUIP_OUTFIT', outfitStyle: item.outfitStyle! })}
                    className="sol-chip pressable ml-1 mt-2 rounded-xl px-3 py-1.5 text-[10.5px] font-bold capitalize"
                  >
                    Wear ({item.outfitStyle})
                  </button>
                ) : null}
              </div>
            );
          })
        )}
      </section>

      {node?.hasShop && shopStock.length > 0 && (
        <section className="space-y-2">
          <h4 className="flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-[0.16em]" style={{ color: 'var(--p-mute)' }}>
            <ShoppingBag size={12} /> {node.name} Counter
          </h4>
          {shopStock.map((entry) => {
            const item = getItemDef(pack, entry.itemId);
            if (!item) return null;
            const price = getItemPrice(item, ruleset, entry.priceOverride);
            return (
              <div key={entry.itemId} className="sol-card flex items-center gap-3 rounded-xl p-2.5">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-xs font-bold" style={{ color: 'var(--p-ink)' }}>
                    {item.name}
                  </div>
                  <div className="text-[10px]" style={{ color: 'var(--p-sub)' }}>
                    {entry.currentQty} left
                    {item.lifeTags?.length ? ` · ${item.lifeTags.slice(0, 2).join(', ')}` : ''}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={entry.currentQty <= 0 || (state.currencies.gold ?? 0) < price}
                  onClick={() => dispatch({ type: 'BUY_ITEM', itemId: item.id })}
                  className="sol-accent-btn pressable shrink-0 rounded-xl px-3 py-1.5 text-[11px] font-bold disabled:opacity-35"
                >
                  Buy · {price}¢
                </button>
              </div>
            );
          })}
        </section>
      )}
    </div>
  );
}

export function SolTownPanel(props: DrawerProps) {
  const { state, pack, onFastTravel } = props;
  const allNodes = getAllWorldNodes(pack, state);
  return (
    <div className="space-y-3">
      <div className="rounded-2xl border p-3 text-[11px]" style={{ background: 'var(--p-map-sea)', borderColor: 'var(--p-line)', color: 'var(--p-ink)' }}>
        <div className="sol-hand text-lg">{state.campaignName} Map</div>
        <p className="mt-0.5 text-[10.5px]" style={{ color: 'var(--p-sub)' }}>
          Walking around town costs <strong>0 slots</strong> and <strong>0 Energy</strong>.
        </p>
      </div>
      <div className="space-y-2">
        {allNodes.map((venue) => {
          const isHere = venue.id === state.currentNodeId;
          const npcsHere = getNpcsAtVenue(state, venue.id);
          const hasAnySynergy = npcsHere.some(hasSynergy);
          return (
            <button
              key={venue.id}
              type="button"
              disabled={isHere}
              onClick={() => onFastTravel?.(venue.id)}
              className={cn(
                'sol-card pressable flex w-full items-center gap-3 rounded-2xl p-3 text-left disabled:opacity-100',
              )}
              style={isHere ? { borderColor: 'var(--p-acc)' } : undefined}
            >
              <span
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
                style={{
                  background: isHere ? 'var(--p-acc-soft)' : 'var(--p-map-land)',
                  color: isHere ? 'var(--p-acc)' : 'var(--p-sub)',
                }}
              >
                <MapPin size={16} />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="sol-hand truncate text-lg leading-5" style={{ color: 'var(--p-ink)' }}>
                    {venue.name}
                  </span>
                  {isHere && (
                    <span className="sol-accent-pill rounded-full px-1.5 py-px text-[8px] font-bold uppercase">
                      Here
                    </span>
                  )}
                  {hasAnySynergy && (
                    <span className="sol-accent-pill inline-flex items-center gap-0.5 rounded-full px-1.5 py-px text-[8px] font-bold">
                      <Sparkles size={8} /> Synergy
                    </span>
                  )}
                </div>
                <p className="mt-0.5 line-clamp-2 text-[10.5px] leading-4" style={{ color: 'var(--p-sub)' }}>
                  {venue.description}
                </p>
                {npcsHere.length > 0 && (
                  <div className="mt-1.5 flex flex-wrap items-center gap-1">
                    {npcsHere.map((npc) => (
                      <span
                        key={npc.id}
                        className="inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[9px] font-bold"
                        style={{
                          background: 'var(--p-soft)',
                          borderColor: hasSynergy(npc) ? 'var(--p-acc)' : 'var(--p-line)',
                          color: 'var(--p-ink)',
                        }}
                      >
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ background: npc.accentColor }}
                        />
                        {npc.name.split(' ')[0]}
                        {hasSynergy(npc) && <span style={{ color: 'var(--p-acc)' }}>✨</span>}
                      </span>
                    ))}
                  </div>
                )}
              </div>
              {!isHere && <ArrowRight size={15} style={{ color: 'var(--p-acc)' }} />}
            </button>
          );
        })}
      </div>
    </div>
  );
}
