import { describe, expect, it } from 'vitest';
import rawRuleset from '../data/mmorpg-ruleset.json';
import { createSandboxWorldPack } from '../data/sandboxWorld';
import {
  buildHarborlightWorldState,
  HARBORLIGHT_EVENTS,
  HARBORLIGHT_JOBS,
} from '../data/solTemplates';
import {
  computeJobLevel,
  dispatchGameAction,
  ensureStampCard,
  getAvailableEventsForState,
  getDailyAdvisePrompt,
  getRentDueAmount,
  getStampCount,
  previewJobShift,
  STAMP_REWARD_GOLD,
} from '../engine';
import { GameState } from '../types/game';
import { RulesetSchema } from '../types/ruleset';

const ruleset = RulesetSchema.parse(rawRuleset);

function makeSolState(seed = 2026, rentEnabled = true) {
  const state = buildHarborlightWorldState({
    campaignId: 'test_sol_s4',
    seed,
    protagonistName: 'Alex',
    protagonistAge: 25,
    config: { rentEnabled, weeklyRent: 140 },
  });
  const pack = createSandboxWorldPack(state);
  return { state, pack };
}

describe('Slice of Life — Stage 4 (Jobs, Rent, Stamp Card, Events & Flowchart)', () => {
  it('verifies balanced economy: 2 Lv 1 walk-in shifts cover 140 weekly rent, and scheduled enrollment grants +20%', () => {
    const { state: start, pack } = makeSolState();
    const job = HARBORLIGHT_JOBS[0];

    const walkInPreview = previewJobShift(start, job);
    expect(walkInPreview.basePay + walkInPreview.estimatedTipMin).toBeGreaterThanOrEqual(75);
    expect((walkInPreview.basePay + walkInPreview.estimatedTipMin) * 2).toBeGreaterThanOrEqual(140);

    const enrolled = dispatchGameAction(
      start,
      { type: 'SOL_ENROLL_SHIFT', jobId: job.id, enrolled: true },
      ruleset,
      pack,
    );
    const schedPreview = previewJobShift(enrolled, job);
    expect(schedPreview.reliabilityMult).toBe(1.2);
    expect(schedPreview.basePay).toBe(Math.round(65 * 1.2 * schedPreview.conditionMult));

    const after1 = dispatchGameAction(enrolled, { type: 'SOL_WORK_SHIFT', jobId: job.id }, ruleset, pack);
    const after2 = dispatchGameAction(after1, { type: 'SOL_WORK_SHIFT', jobId: job.id }, ruleset, pack);
    expect(after2.currencies.gold! - start.currencies.gold!).toBeGreaterThanOrEqual(140);
    expect(after2.lifeSim!.jobProgress![job.id].shiftsCompleted).toBe(2);
    expect(computeJobLevel(3)).toBe(2);
    expect(computeJobLevel(7)).toBe(3);
    expect(computeJobLevel(18)).toBe(5);
  });

  it('grants +35% stat XP and +20 Bond when working with a Tier 2+ Synergy resident at the venue', () => {
    const { state: base, pack } = makeSolState();
    const cafeJob = HARBORLIGHT_JOBS[0]; // hl_cafe (Mika is here on Mon morning)
    const state: GameState = {
      ...base,
      entities: {
        ...base.entities,
        sol_mika: {
          ...base.entities.sol_mika,
          locationNodeId: 'hl_cafe',
          relationship: {
            ...base.entities.sol_mika.relationship!,
            met: true,
            tier: 2,
            bond: 260,
            status: 'friend',
          },
        },
      },
    };

    const preview = previewJobShift(state, cafeJob);
    expect(preview.synergyActive).toBe(true);
    const rainMult = state.lifeSim!.weather === 'rainy' ? 1.25 : 1;
    expect(preview.xpGain).toBe(Math.round(cafeJob.statXp * 1.35 * rainMult));

    const afterShift = dispatchGameAction(state, { type: 'SOL_WORK_SHIFT', jobId: cafeJob.id }, ruleset, pack);
    expect(afterShift.entities.sol_mika.relationship!.bond).toBe(280);
  });

  it('handles Sunday rent auto-deduct, Overdue state with mild mood dip (no game-over), Cozy off toggle, and Harbor Loan', () => {
    // Affordable Sunday night rollover
    const { state: baseRich, pack } = makeSolState();
    const sundayRich: GameState = {
      ...baseRich,
      currencies: { gold: 200 },
      lifeSim: { ...baseRich.lifeSim!, day: 7, weekday: 'Sun', slot: 'night' },
    };
    const mondayRich = dispatchGameAction(sundayRich, { type: 'SOL_SLEEP' }, ruleset, pack);
    expect(mondayRich.currencies.gold).toBe(60);
    expect(mondayRich.lifeSim!.rent!.overdueWeeks).toBe(0);

    // Unaffordable Sunday night rollover -> Overdue, mild stress, NO game-over
    const sundayBroke: GameState = {
      ...baseRich,
      currencies: { gold: 20 },
      lifeSim: { ...baseRich.lifeSim!, day: 7, weekday: 'Sun', slot: 'night', mood: 70 },
    };
    const mondayBroke = dispatchGameAction(sundayBroke, { type: 'SOL_SLEEP' }, ruleset, pack);
    expect(mondayBroke.lifeSim!.rent!.overdueWeeks).toBe(1);
    expect(mondayBroke.lifeSim!.rent!.overdueAmount).toBe(140);
    expect(mondayBroke.lifeSim!.mood).toBeLessThan(70);
    expect(mondayBroke.combat).toBeNull();

    // Harbor Loan grants safety-net coins cleanly
    const loaned = dispatchGameAction(mondayBroke, { type: 'SOL_PAY_RENT', mode: 'loan' }, ruleset, pack);
    expect(loaned.currencies.gold).toBe(160);
    expect(loaned.lifeSim!.rent!.loanBalance).toBe(140);

    // Cozy mode disables rent completely
    const { state: cozyBase, pack: cozyPack } = makeSolState(2026, false);
    const cozySun: GameState = {
      ...cozyBase,
      currencies: { gold: 0 },
      lifeSim: { ...cozyBase.lifeSim!, day: 7, weekday: 'Sun', slot: 'night' },
    };
    const cozyMon = dispatchGameAction(cozySun, { type: 'SOL_SLEEP' }, ruleset, cozyPack);
    expect(getRentDueAmount(cozyMon)).toBe(0);
    expect(cozyMon.lifeSim!.rent?.overdueWeeks ?? 0).toBe(0);
  });

  it('tracks in-game Weekly Stamp Card, awards bonus at 5/5, and resets on Monday rollover', () => {
    const { state: base, pack } = makeSolState();
    let s: GameState = {
      ...base,
      entities: {
        ...base.entities,
        sol_mika: {
          ...base.entities.sol_mika,
          relationship: { ...base.entities.sol_mika.relationship!, met: true, status: 'acquaintance' },
        },
      },
    };
    s = dispatchGameAction(s, { type: 'SOL_WORK_SHIFT', jobId: 'job_cafe' }, ruleset, pack);
    s = dispatchGameAction(s, { type: 'SOL_TRAIN_ACTIVITY', statKey: 'wit', label: 'Study', venueNodeId: 'hl_library' }, ruleset, pack);
    s = dispatchGameAction(s, { type: 'SOL_GIVE_GIFT', entityId: 'sol_mika', itemId: 'sol_pastry' }, ruleset, pack);
    const advisePrompt = getDailyAdvisePrompt(s.entities.sol_mika, s.lifeSim!.day);
    s = dispatchGameAction(s, { type: 'SOL_ANSWER_ADVISE', entityId: 'sol_mika', choiceId: advisePrompt.choices[0].id }, ruleset, pack);
    s = dispatchGameAction(s, { type: 'ACCEPT_BOUNTY', questId: 'sol_err_cafe_beans' }, ruleset, pack);
    s = dispatchGameAction(s, { type: 'SOL_COMPLETE_ERRAND', questId: 'sol_err_cafe_beans' }, ruleset, pack);

    const card = ensureStampCard(s);
    expect(getStampCount(card)).toBe(5);
    const beforeGold = s.currencies.gold!;
    const claimed = dispatchGameAction(s, { type: 'SOL_CLAIM_STAMP_REWARD' }, ruleset, pack);
    expect(claimed.currencies.gold).toBe(beforeGold + STAMP_REWARD_GOLD);
    expect(claimed.lifeSim!.stampCard!.rewardClaimed).toBe(true);

    // Advance past Sunday into Week 2 -> fresh empty Stamp Card
    const nextWeek: GameState = {
      ...claimed,
      lifeSim: { ...claimed.lifeSim!, day: 8, weekday: 'Mon' },
    };
    expect(getStampCount(ensureStampCard(nextWeek))).toBe(0);
    expect(ensureStampCard(nextWeek).weekNumber).toBe(2);
  });

  it('unlocks Heart Events, enforces stat checks, sets Route Flags, and completes Flowchart state', () => {
    const { state: base, pack } = makeSolState();
    const state: GameState = {
      ...base,
      entities: {
        ...base.entities,
        sol_mika: {
          ...base.entities.sol_mika,
          relationship: {
            ...base.entities.sol_mika.relationship!,
            met: true,
            tier: 2,
            bond: 260,
            status: 'friend',
          },
        },
      },
    };
    const available = getAvailableEventsForState(state, HARBORLIGHT_EVENTS);
    expect(available.some((e) => e.id === 'ev_mika_t2')).toBe(true);

    // Stat-gated option blocked at Wit Lv 1
    const blocked = dispatchGameAction(
      state,
      { type: 'SOL_RESOLVE_EVENT_CHOICE', eventId: 'ev_mika_t2', choiceId: 'mika_t2_honest' },
      ruleset,
      pack,
    );
    expect(blocked.lifeSim!.completedEventIds ?? []).not.toContain('ev_mika_t2');

    // Non-gated option completes, records Route Flag & Flowchart history
    const resolved = dispatchGameAction(
      state,
      { type: 'SOL_RESOLVE_EVENT_CHOICE', eventId: 'ev_mika_t2', choiceId: 'mika_t2_warm' },
      ruleset,
      pack,
    );
    expect(resolved.lifeSim!.completedEventIds).toContain('ev_mika_t2');
    expect(resolved.dialogueFlags).toContain('mika_t2_warm');
    expect(resolved.lifeSim!.eventChoiceHistory!['ev_mika_t2']).toBe('Toast to quiet evenings');
    expect(resolved.entities.sol_mika.relationship!.routeFlags).toContain('mika_t2_warm');
  });

  it('ignores Stage 4 actions in RPG mode cleanly', () => {
    const { state: base, pack } = makeSolState();
    const rpg: GameState = { ...base, gameMode: 'rpg', lifeSim: undefined };
    expect(dispatchGameAction(rpg, { type: 'SOL_WORK_SHIFT', jobId: 'job_cafe' }, ruleset, pack)).toBe(rpg);
    expect(dispatchGameAction(rpg, { type: 'SOL_PAY_RENT' }, ruleset, pack)).toBe(rpg);
    expect(dispatchGameAction(rpg, { type: 'SOL_CLAIM_STAMP_REWARD' }, ruleset, pack)).toBe(rpg);
    expect(
      dispatchGameAction(rpg, { type: 'SOL_RESOLVE_EVENT_CHOICE', eventId: 'ev_mika_t2', choiceId: 'mika_t2_warm' }, ruleset, pack),
    ).toBe(rpg);
  });
});
