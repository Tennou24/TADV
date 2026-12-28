import { describe, expect, it } from 'vitest';
import rawRuleset from '../data/mmorpg-ruleset.json';
import { createSandboxWorldPack } from '../data/sandboxWorld';
import { buildHarborlightWorldState, HARBORLIGHT_ITEMS } from '../data/solTemplates';
import {
  advanceReadyTier,
  applyBondDelta,
  BOND_THRESHOLDS,
  dispatchGameAction,
  getDailyAdvisePrompt,
  getNpcLocationForSlot,
  getNpcsAtVenue,
  getSameGiftMultiplier,
  getSynergyNpcsAtVenue,
  giveGiftToNpc,
  scoreGift,
} from '../engine';
import { GameState } from '../types/game';
import { Ruleset, RulesetSchema } from '../types/ruleset';

const RULESET: Ruleset = RulesetSchema.parse(rawRuleset);

function makeState(config?: Parameters<typeof buildHarborlightWorldState>[0]['config']) {
  const state = buildHarborlightWorldState({
    campaignId: 'sol_s2_test',
    seed: 2026,
    protagonistAge: 24,
    protagonistPronouns: 'she/her',
    protagonistGender: 'woman',
    config,
  });
  const pack = createSandboxWorldPack(state);
  return { state, pack };
}

function getItem(id: string) {
  return HARBORLIGHT_ITEMS.find((i) => i.id === id)!;
}

describe('SoL Stage 2 — Bond track, READY gate, caps & pace', () => {
  it('sets READY! with overflow banked up to next threshold - 1 and enforces max 1 tier-up/day', () => {
    const { state } = makeState();
    const mika = state.entities.sol_mika;
    const baseRel = { ...mika.relationship!, met: true, status: 'acquaintance' as const };

    // Huge gift (e.g. Birthday x3 +240) at Tier 0 sets READY! and banks cleanly at 240 (<= 249)
    const gained = applyBondDelta(baseRel, 300, { pace: 'balanced', currentDay: 1, source: 'gift' });
    expect(gained.relationship.ready).toBe(true);
    expect(gained.relationship.bond).toBe(BOND_THRESHOLDS[2] - 1); // 249

    const t1 = advanceReadyTier({ ...mika, relationship: gained.relationship }, 1);
    expect(t1.ok).toBe(true);
    if (!t1.ok) return;
    expect(t1.entity.relationship?.tier).toBe(1);
    expect(t1.entity.relationship?.ready).toBe(false);
    expect(t1.entity.relationship?.lastTierUpDay).toBe(1);

    // Same day cannot trigger a second tier-up even with more bond points
    const blocked = applyBondDelta(t1.entity.relationship!, 50, { pace: 'balanced', currentDay: 1, source: 'gift' });
    expect(blocked.relationship.ready).toBe(false);
    expect(blocked.relationship.bond).toBe(BOND_THRESHOLDS[2] - 1);
    expect(blocked.blockedReason).toBe('daily_tier_limit');

    // Next day unlocks Tier 2 READY!
    const nextDay = applyBondDelta(blocked.relationship, 10, { pace: 'balanced', currentDay: 2, source: 'gift' });
    expect(nextDay.relationship.ready).toBe(true);
  });

  it('requires >= 1 hangout/date before crossing into Tier 3', () => {
    const { state } = makeState();
    const rel = {
      ...state.entities.sol_mika.relationship!,
      met: true,
      tier: 2 as const,
      bond: 440,
      status: 'friend' as const,
      hangoutsCompleted: 0,
    };
    const capped = applyBondDelta(rel, 50, { pace: 'balanced', currentDay: 4, source: 'gift' });
    expect(capped.relationship.bond).toBe(449);
    expect(capped.relationship.ready).toBe(false);
    expect(capped.blockedReason).toBe('needs_hangout');

    const withHangout = applyBondDelta(
      { ...rel, hangoutsCompleted: 1 },
      50,
      { pace: 'balanced', currentDay: 4, source: 'gift' },
    );
    expect(withHangout.relationship.ready).toBe(true);
  });

  it('scales positive gains by bondPace and clamps RP bond to [-5,+3] / +8 max/day with zero idle decay', () => {
    const { state, pack } = makeState({ bondPace: 'story' });
    const base = { ...state.entities.sol_mika.relationship!, met: true, status: 'acquaintance' as const };
    const storyGain = applyBondDelta(base, 20, { pace: 'story', currentDay: 1, source: 'advise' });
    const slowGain = applyBondDelta(base, 20, { pace: 'slow_burn', currentDay: 1, source: 'advise' });
    expect(storyGain.appliedDelta).toBe(30);
    expect(slowGain.appliedDelta).toBe(12);

    // RP daily cap +8/day
    let rpRel: import('../types/lifeSim').RelationshipState = { ...base };
    for (let i = 0; i < 4; i++) {
      rpRel = applyBondDelta(rpRel, 5, { pace: 'balanced', currentDay: 1, source: 'rp' }).relationship;
    }
    expect(rpRel.bond).toBe(8);
    expect(rpRel.dailyBondGain).toBe(8);

    // Negative RP clamped to -5
    const dropped = applyBondDelta(rpRel, -20, { pace: 'balanced', currentDay: 1, source: 'rp' });
    expect(dropped.appliedDelta).toBe(-5);

    // Zero idle decay across sleep rollover + daily flags reset
    let s: GameState = {
      ...state,
      entities: {
        ...state.entities,
        sol_mika: {
          ...state.entities.sol_mika,
          relationship: { ...base, bond: 120, tier: 1, dailyBondGain: 8, dailyGiftGiven: true, dailyAdviseDone: true },
        },
      },
    };
    s = dispatchGameAction(s, { type: 'SOL_SLEEP' }, RULESET, pack);
    expect(s.entities.sol_mika.relationship?.bond).toBe(120);
    expect(s.entities.sol_mika.relationship?.dailyBondGain).toBe(0);
    expect(s.entities.sol_mika.relationship?.dailyGiftGiven).toBe(false);
    expect(s.entities.sol_mika.relationship?.dailyAdviseDone).toBe(false);
  });
});

describe('SoL Stage 2 — Confession, QPP, Platonic invariance & Mono vs Poly', () => {
  function tier3State(config?: Parameters<typeof buildHarborlightWorldState>[0]['config']) {
    const { state, pack } = makeState(config);
    const makeT3 = (id: string) => ({
      ...state.entities[id],
      relationship: {
        ...state.entities[id].relationship!,
        met: true,
        tier: 3 as const,
        bond: 470,
        status: 'close_friend' as const,
        hangoutsCompleted: 1,
      },
    });
    return {
      pack,
      state: {
        ...state,
        entities: {
          ...state.entities,
          sol_mika: makeT3('sol_mika'),
          sol_ren: makeT3('sol_ren'),
        },
      },
    };
  }

  it('keeps Stay Friends zero-penalty and enforces platonic_only & QPP properly', () => {
    const { state, pack } = tier3State({ pairingMode: 'platonic_only' });
    const denied = dispatchGameAction(state, { type: 'SOL_CONFESS', entityId: 'sol_mika' }, RULESET, pack);
    expect(denied.entities.sol_mika.relationship?.status).toBe('close_friend');
    expect(denied.feed.at(-1)?.kind).toBe('warning');

    const qpp = dispatchGameAction(state, { type: 'SOL_SET_QPP', entityId: 'sol_mika' }, RULESET, pack);
    expect(qpp.entities.sol_mika.relationship?.status).toBe('qpp');

    const plat = dispatchGameAction(state, { type: 'SOL_STAY_PLATONIC', entityId: 'sol_ren' }, RULESET, pack);
    expect(plat.entities.sol_ren.relationship?.status).toBe('platonic');
    expect(plat.entities.sol_ren.relationship?.bond).toBe(470);
  });

  it('triggers Tension on 2nd confession in Monogamous mode (repairable via Apologize) and allows multi-partner in Poly', () => {
    const { state: monoState, pack } = tier3State({ relationshipModel: 'monogamous' });
    let s = dispatchGameAction(monoState, { type: 'SOL_CONFESS', entityId: 'sol_mika' }, RULESET, pack);
    expect(s.entities.sol_mika.relationship?.status).toBe('dating');

    s = dispatchGameAction(s, { type: 'SOL_CONFESS', entityId: 'sol_ren' }, RULESET, pack);
    expect(s.entities.sol_ren.relationship?.status).toBe('tense');

    const beforeSlot = s.lifeSim!.slot;
    s = dispatchGameAction(s, { type: 'SOL_APOLOGIZE', entityId: 'sol_ren' }, RULESET, pack);
    expect(s.entities.sol_ren.relationship?.status).toBe('close_friend');
    expect(s.entities.sol_ren.relationship?.bond).toBe(485);
    expect(s.lifeSim!.slot).not.toBe(beforeSlot);

    const { state: polyState, pack: polyPack } = tier3State({ relationshipModel: 'polyamorous' });
    let p = dispatchGameAction(polyState, { type: 'SOL_CONFESS', entityId: 'sol_mika' }, RULESET, polyPack);
    p = dispatchGameAction(p, { type: 'SOL_CONFESS', entityId: 'sol_ren' }, RULESET, polyPack);
    expect(p.entities.sol_mika.relationship?.status).toBe('dating');
    expect(p.entities.sol_ren.relationship?.status).toBe('dating');
  });
});

describe('SoL Stage 2 — 5-tier Gifts, Birthday x3, Fatigue, Discovery, Schedules, Synergy & Advise', () => {
  it('scores all 5 gift tiers, applies Birthday x3 & repeat fatigue (100% -> 50% -> 25%), and auto-discovers tags', () => {
    const { state, pack } = makeState();
    const mika = state.entities.sol_mika;

    expect(scoreGift(getItem('sol_coffee'), mika).reaction).toBe('loved');
    expect(scoreGift(getItem('sol_pastry'), mika).reaction).toBe('liked');
    expect(scoreGift(getItem('sol_paperback'), mika).reaction).toBe('neutral');
    expect(scoreGift(getItem('sol_bento'), mika).reaction).toBe('disliked');
    expect(scoreGift(getItem('sol_candle'), mika).reaction).toBe('hated');

    // Give pastry (+45 liked) on Day 1 from inventory
    const gifted = dispatchGameAction(state, { type: 'SOL_GIVE_GIFT', entityId: 'sol_mika', itemId: 'sol_pastry' }, RULESET, pack);
    expect(gifted.entities.sol_mika.relationship?.bond).toBe(45);
    expect(gifted.entities.sol_mika.relationship?.discoveredMatrix?.sweet).toBe('liked');
    expect(gifted.entities.sol_mika.relationship?.dailyGiftGiven).toBe(true);
    expect(gifted.inventory.find((i) => i.itemId === 'sol_pastry')).toBeUndefined();

    // Daily 1-gift cap blocks a second gift same day
    const blocked = dispatchGameAction(gifted, { type: 'SOL_GIVE_GIFT', entityId: 'sol_mika', itemId: 'sol_scarf' }, RULESET, pack);
    expect(blocked.entities.sol_mika.relationship?.bond).toBe(45);

    // Same-gift fatigue curve: 100% -> 50% -> 25%, resets after skipping 2 days (day diff >= 3)
    const relBase = gifted.entities.sol_mika.relationship!;
    expect(getSameGiftMultiplier(relBase, 'sol_pastry', 2)).toEqual({ multiplier: 0.5, nextStreak: 2 });
    expect(getSameGiftMultiplier({ ...relBase, sameGiftStreak: 2, lastGiftDay: 2 }, 'sol_pastry', 3)).toEqual({ multiplier: 0.25, nextStreak: 3 });
    expect(getSameGiftMultiplier({ ...relBase, sameGiftStreak: 3, lastGiftDay: 3 }, 'sol_pastry', 6)).toEqual({ multiplier: 1, nextStreak: 1 });
    expect(getSameGiftMultiplier(relBase, 'sol_coffee', 2)).toEqual({ multiplier: 1, nextStreak: 1 });

    // Birthday x3 on Spring 9 for Mika
    const bdayLife = { ...state.lifeSim!, day: 9, season: 'spring' as const, dayOfSeason: 9 };
    const bdayGift = giveGiftToNpc(mika, getItem('sol_coffee'), bdayLife);
    expect(bdayGift.ok).toBe(true);
    if (!bdayGift.ok) return;
    expect(bdayGift.birthdayBonus).toBe(true);
    expect(bdayGift.delta).toBe(240);
    expect(bdayGift.entity.relationship?.ready).toBe(true);
  });

  it('moves NPCs on weekday/weekend 4-slot schedules, detects Synergy, and runs daily Advise (0 slots)', () => {
    const { state, pack } = makeState();
    // Day 1 (Mon) Morning: Mika at cafe, evening at pier
    expect(getNpcLocationForSlot(state.entities.sol_mika, 1, 'morning')).toBe('hl_cafe');
    expect(getNpcLocationForSlot(state.entities.sol_mika, 1, 'evening')).toBe('hl_pier');
    // Day 6 (Sat) Morning: Ren at cafe
    expect(getNpcLocationForSlot(state.entities.sol_ren, 6, 'morning')).toBe('hl_cafe');

    expect(getNpcsAtVenue(state, 'hl_cafe').map((e) => e.id)).toContain('sol_mika');
    expect(getSynergyNpcsAtVenue(state, 'hl_cafe')).toHaveLength(0);

    // Promote Mika to met Tier 2 -> Synergy activates at Cafe
    const synState: GameState = {
      ...state,
      entities: {
        ...state.entities,
        sol_mika: {
          ...state.entities.sol_mika,
          relationship: { ...state.entities.sol_mika.relationship!, met: true, tier: 2, status: 'friend' },
        },
      },
    };
    expect(getSynergyNpcsAtVenue(synState, 'hl_cafe').map((e) => e.id)).toEqual(['sol_mika']);

    // Daily Advise costs 0 slots: +20 aligned / +10 alternate
    const prompt = getDailyAdvisePrompt(state.entities.sol_mika, 1);
    const aligned = prompt.choices.find((c) => c.aligned)!;
    const alt = prompt.choices.find((c) => !c.aligned)!;
    const advAligned = dispatchGameAction(state, { type: 'SOL_ANSWER_ADVISE', entityId: 'sol_mika', choiceId: aligned.id }, RULESET, pack);
    expect(advAligned.entities.sol_mika.relationship?.bond).toBe(20);
    expect(advAligned.lifeSim?.slot).toBe('morning');

    const advAlt = dispatchGameAction(state, { type: 'SOL_ANSWER_ADVISE', entityId: 'sol_mika', choiceId: alt.id }, RULESET, pack);
    expect(advAlt.entities.sol_mika.relationship?.bond).toBe(10);

    // Meet sync pins unmet NPCs cleanly & vibe hints toggle persists
    let metState = dispatchGameAction(state, { type: 'SOL_CHECK_SYNC_AMBIENT', entityId: 'sol_ren' }, RULESET, pack);
    expect(metState.entities.sol_ren.relationship?.met).toBe(true);
    metState = dispatchGameAction(metState, { type: 'SOL_SET_VIBE_HINTS', enabled: false }, RULESET, pack);
    expect(metState.lifeSim?.config.showVibeHints).toBe(false);

    // Snack use restores Energy & Mood
    const tired: GameState = { ...state, lifeSim: { ...state.lifeSim!, energy: 50, mood: 60 } };
    const snacked = dispatchGameAction(tired, { type: 'SOL_USE_SNACK', itemId: 'sol_pastry' }, RULESET, pack);
    expect(snacked.lifeSim?.energy).toBe(75);
    expect(snacked.lifeSim?.mood).toBe(70);
  });
});
