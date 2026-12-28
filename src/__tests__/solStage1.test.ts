import { describe, expect, it } from 'vitest';
import rawRuleset from '../data/mmorpg-ruleset.json';
import { createEmptyWorldDraft, createSandboxWorldPack } from '../data/sandboxWorld';
import {
  buildCustomSolWorldState,
  buildHarborlightWorldState,
  createHarborlightCast,
} from '../data/solTemplates';
import {
  advanceLifeSlot,
  checkPairingCompatibility,
  computeCondition,
  computeWeather,
  createCustomPronouns,
  createDefaultLifeProfile,
  createInitialLifeSimState,
  dispatchGameAction,
  evaluateMonogamyStatus,
  formatPronounTemplate,
  getSeasonForDay,
  getWeekdayForDay,
  migrateGameState,
  PRONOUN_PRESETS,
  sleepLifeRollover,
  validateAdultAge,
} from '../engine';
import { GameState } from '../types/game';
import { Ruleset, RulesetSchema } from '../types/ruleset';

const DEFAULT_RULESET: Ruleset = RulesetSchema.parse(rawRuleset);

function makeSolState(overrides: Parameters<typeof buildHarborlightWorldState>[0] = { campaignId: 'sol_test', seed: 4242 }) {
  const state = buildHarborlightWorldState(overrides);
  const pack = createSandboxWorldPack(state);
  return { state, pack };
}

describe('SoL Stage 1 — 4-slot clock, calendar, weather & fatigue', () => {
  it('progresses Morning 08:00 -> Afternoon 13:00 -> Evening 18:00 -> Night 21:30 -> Sleep Day 2 08:00 and syncs 06:00 rollover', () => {
    const { state: initial, pack } = makeSolState();
    expect(initial.lifeSim?.slot).toBe('morning');
    expect(initial.clock.hour).toBe(8);
    expect(initial.clock.minute).toBe(0);

    let s: GameState = dispatchGameAction(initial, { type: 'SOL_PASS_SLOT', mode: 'advance', reason: 'Read' }, DEFAULT_RULESET, pack);
    expect(s.lifeSim?.slot).toBe('afternoon');
    expect(s.clock.hour).toBe(13);
    expect(s.clock.minute).toBe(0);

    s = dispatchGameAction(s, { type: 'SOL_PASS_SLOT', mode: 'advance', reason: 'Walk' }, DEFAULT_RULESET, pack);
    expect(s.lifeSim?.slot).toBe('evening');
    expect(s.clock.hour).toBe(18);
    expect(s.clock.minute).toBe(0);

    s = dispatchGameAction(s, { type: 'SOL_PASS_SLOT', mode: 'advance', reason: 'Dinner' }, DEFAULT_RULESET, pack);
    expect(s.lifeSim?.slot).toBe('night');
    expect(s.clock.hour).toBe(21);
    expect(s.clock.minute).toBe(30);

    // Passing night sleeps cleanly past the 06:00 clock.ts rollover boundary
    s = dispatchGameAction(s, { type: 'SOL_PASS_SLOT', mode: 'advance', strenuous: false, reason: 'Quiet night' }, DEFAULT_RULESET, pack);
    expect(s.lifeSim?.day).toBe(2);
    expect(s.lifeSim?.slot).toBe('morning');
    expect(s.lifeSim?.weekday).toBe('Tue');
    expect(s.lifeSim?.energy).toBe(100);
    expect(s.clock.day).toBe(2);
    expect(s.clock.hour).toBe(8);
    expect(s.clock.lastRefreshDay).toBe(2);
  });

  it('applies late-night fatigue (80/100 Energy next morning) when strenuous at Night', () => {
    const { state: initial, pack } = makeSolState();
    let s: GameState = {
      ...initial,
      lifeSim: { ...initial.lifeSim!, slot: 'night', energy: 40, mood: 65 },
      clock: { ...initial.clock, hour: 21, minute: 30, totalMinutes: 21 * 60 + 30 },
    };
    const res = advanceLifeSlot(s, DEFAULT_RULESET, pack, { strenuous: true, reason: 'Late shift' });
    expect(res.slept).toBe(true);
    expect(res.state.lifeSim?.day).toBe(2);
    expect(res.state.lifeSim?.energy).toBe(80);
    expect(res.state.lifeSim?.lateNightFatigue).toBe(false);

    // Non-strenuous sleep restores full 100/100
    const rested = sleepLifeRollover(res.state, DEFAULT_RULESET, pack, { lateNight: false });
    expect(rested.state.lifeSim?.energy).toBe(100);
  });

  it('wraps weekdays and 14-day / 28-day seasons accurately', () => {
    expect(getWeekdayForDay(1)).toBe('Mon');
    expect(getWeekdayForDay(7)).toBe('Sun');
    expect(getWeekdayForDay(8)).toBe('Mon');

    expect(getSeasonForDay(1, 14)).toEqual({ season: 'spring', dayOfSeason: 1 });
    expect(getSeasonForDay(14, 14)).toEqual({ season: 'spring', dayOfSeason: 14 });
    expect(getSeasonForDay(15, 14)).toEqual({ season: 'summer', dayOfSeason: 1 });
    expect(getSeasonForDay(29, 14)).toEqual({ season: 'autumn', dayOfSeason: 1 });
    expect(getSeasonForDay(43, 14)).toEqual({ season: 'winter', dayOfSeason: 1 });
    expect(getSeasonForDay(57, 14)).toEqual({ season: 'spring', dayOfSeason: 1 });

    expect(getSeasonForDay(28, 28)).toEqual({ season: 'spring', dayOfSeason: 28 });
    expect(getSeasonForDay(29, 28)).toEqual({ season: 'summer', dayOfSeason: 1 });
    expect(getSeasonForDay(113, 28)).toEqual({ season: 'spring', dayOfSeason: 1 });
  });

  it('computes deterministic weather from rngSeed + day and never snows in summer', () => {
    const a = computeWeather(12345, 7, 'spring');
    const b = computeWeather(12345, 7, 'spring');
    expect(a).toBe(b);

    for (let day = 1; day <= 60; day++) {
      expect(computeWeather(99, day, 'summer')).not.toBe('snow');
    }
    const winterSample = Array.from({ length: 40 }, (_, i) => computeWeather(77, i + 1, 'winter'));
    expect(winterSample).toContain('snow');
  });

  it('maps Condition tiers accurately (Slump -> Normal -> Good -> Peak)', () => {
    expect(computeCondition(15, 20)).toBe('slump');
    expect(computeCondition(50, 50)).toBe('normal');
    expect(computeCondition(72, 75)).toBe('good');
    expect(computeCondition(90, 90)).toBe('peak');
    expect(computeCondition(90, 90, true)).toBe('good');
  });
});

describe('SoL Stage 1 — Inclusive pronouns, hard age >= 18 floor & pairing compatibility', () => {
  it('formats structured pronoun presets and custom pronouns without misgendering', () => {
    const tpl = '{Sub} dropped {pos_adj} keys; {sub} {is_are} grabbing {obj} before heading home by {ref}. That scarf is {pos}.';
    expect(formatPronounTemplate(tpl, PRONOUN_PRESETS['she/her'])).toBe(
      'She dropped her keys; she is grabbing her before heading home by herself. That scarf is hers.',
    );
    expect(formatPronounTemplate(tpl, PRONOUN_PRESETS['he/him'])).toBe(
      'He dropped his keys; he is grabbing him before heading home by himself. That scarf is his.',
    );
    expect(formatPronounTemplate(tpl, PRONOUN_PRESETS['they/them'])).toBe(
      'They dropped their keys; they are grabbing them before heading home by themself. That scarf is theirs.',
    );

    const neo = createCustomPronouns({
      sub: 'ze',
      obj: 'zir',
      posAdj: 'zir',
      pos: 'zirs',
      ref: 'zirself',
      pluralVerb: false,
    });
    expect(formatPronounTemplate('{Sub} {is_are} smiling to {ref}.', neo)).toBe('Ze is smiling to zirself.');
  });

  it('enforces the hard age >= 18 floor across validators, world creation, cast, and profile updates', () => {
    const badAges: unknown[] = [17, 16, 0, -5, '', '   ', '17', 'almost 18', '18ish', 'unknown', null, undefined, NaN, 18.5];
    for (const bad of badAges) {
      expect(validateAdultAge(bad).ok).toBe(false);
    }
    expect(validateAdultAge(18)).toEqual({ ok: true, age: 18 });
    expect(validateAdultAge('29')).toEqual({ ok: true, age: 29 });

    expect(() => buildHarborlightWorldState({ campaignId: 'bad', protagonistAge: 17 })).toThrow(/18/);

    const draft = createEmptyWorldDraft();
    draft.gameMode = 'slice_of_life';
    draft.solConfig = { templateId: 'custom' };
    draft.worldName = 'Test Town';
    draft.protagonist.name = 'Sam';
    draft.protagonist.age = '22';
    draft.people = [
      { id: 'p1', name: 'Minor Test', kind: 'npc', role: 'NPC', blurb: '', profile: { age: '17' }, voice: '', never: '', samples: '' },
    ];
    expect(() => buildCustomSolWorldState(draft, DEFAULT_RULESET, { campaignId: 'bad_npc' })).toThrow(/18/);

    const cast = createHarborlightCast();
    for (const npc of Object.values(cast)) {
      expect(npc.lifeProfile?.age).toBeGreaterThanOrEqual(18);
    }

    const { state, pack } = makeSolState();
    const rejected = dispatchGameAction(
      state,
      { type: 'SOL_UPDATE_PROFILE', entityId: 'pc_protagonist', patch: { age: 16 } },
      DEFAULT_RULESET,
      pack,
    );
    expect(rejected.entities.pc_protagonist.lifeProfile?.age).toBe(23);
    expect(rejected.feed.at(-1)?.kind).toBe('warning');

    const accepted = dispatchGameAction(
      state,
      { type: 'SOL_UPDATE_PROFILE', entityId: 'pc_protagonist', patch: { age: 28, pronouns: PRONOUN_PRESETS['she/they'] } },
      DEFAULT_RULESET,
      pack,
    );
    expect(accepted.entities.pc_protagonist.lifeProfile?.age).toBe(28);
    expect(accepted.entities.pc_protagonist.pronouns).toBe('she/they');
  });

  it('evaluates pairing compatibility matrix and mono/poly checks cleanly', () => {
    const womanStraight = createDefaultLifeProfile({ age: 24, pronouns: 'she/her', genderIdentity: 'woman', orientation: 'straight' });
    const womanLesbian = createDefaultLifeProfile({ age: 25, pronouns: 'she/her', genderIdentity: 'woman', orientation: 'lesbian' });
    const manOpen = createDefaultLifeProfile({ age: 26, pronouns: 'he/him', genderIdentity: 'man', orientation: 'open' });
    const nbAce = createDefaultLifeProfile({ age: 25, pronouns: 'they/them', genderIdentity: 'nonbinary', orientation: 'ace_aro' });

    expect(checkPairingCompatibility(womanStraight, womanLesbian, { pairingMode: 'everyone_open' }).romanticAllowed).toBe(true);
    expect(checkPairingCompatibility(womanStraight, womanLesbian, { pairingMode: 'custom_orientations' }).romanticAllowed).toBe(false);
    expect(checkPairingCompatibility(womanStraight, womanLesbian, { pairingMode: 'custom_orientations' }).qppAllowed).toBe(true);
    expect(checkPairingCompatibility(womanStraight, manOpen, { pairingMode: 'custom_orientations' }).romanticAllowed).toBe(true);
    expect(checkPairingCompatibility(nbAce, manOpen, { pairingMode: 'custom_orientations' }).romanticAllowed).toBe(false);
    expect(checkPairingCompatibility(nbAce, manOpen, { pairingMode: 'custom_orientations' }).qppAllowed).toBe(true);
    expect(checkPairingCompatibility(womanStraight, manOpen, { pairingMode: 'platonic_only' }).romanticAllowed).toBe(false);

    expect(evaluateMonogamyStatus(['sol_mika'], 'sol_ren', 'monogamous')).toEqual({
      clear: false,
      conflictPartnerIds: ['sol_mika'],
    });
    expect(evaluateMonogamyStatus(['sol_mika'], 'sol_mika', 'monogamous').clear).toBe(true);
    expect(evaluateMonogamyStatus(['sol_mika'], 'sol_ren', 'polyamorous').clear).toBe(true);
  });
});

describe('SoL Stage 1 — Free travel, config persistence, migration & RPG isolation', () => {
  it('moves freely between Harborlight venues for 0 slots, 0 Energy, and 0 minutes', () => {
    const { state, pack } = makeSolState();
    const walked = dispatchGameAction(state, { type: 'TRAVEL', toNodeId: 'hl_cafe' }, DEFAULT_RULESET, pack);
    expect(walked.currentNodeId).toBe('hl_cafe');
    expect(walked.lifeSim?.slot).toBe('morning');
    expect(walked.lifeSim?.energy).toBe(100);
    expect(walked.clock.totalMinutes).toBe(state.clock.totalMinutes);

    // Direct jump to any visited Harborlight venue also costs 0 slots/Energy
    const jumped = dispatchGameAction(walked, { type: 'TRAVEL', toNodeId: 'hl_pier' }, DEFAULT_RULESET, pack);
    expect(jumped.currentNodeId).toBe('hl_pier');
    expect(jumped.lifeSim?.slot).toBe('morning');
    expect(jumped.clock.totalMinutes).toBe(state.clock.totalMinutes);
  });

  it('saves speechLanguage, longVowelStyle, bondPace, contentMode, and themePref in lifeSim.config', () => {
    const { state, pack } = makeSolState({
      campaignId: 'sol_cfg',
      seed: 101,
      config: {
        seasonLength: 28,
        rentEnabled: false,
        speechLanguage: 'romaji_en',
        longVowelStyle: 'ou',
        bondPace: 'slow_burn',
        contentMode: 'explicit',
        themePref: 'auto',
      },
    });
    expect(state.lifeSim?.config.seasonLength).toBe(28);
    expect(state.lifeSim?.config.rentEnabled).toBe(false);
    expect(state.lifeSim?.config.speechLanguage).toBe('romaji_en');
    expect(state.lifeSim?.config.longVowelStyle).toBe('ou');
    expect(state.lifeSim?.config.bondPace).toBe('slow_burn');
    expect(state.lifeSim?.config.contentMode).toBe('explicit');

    const switched = dispatchGameAction(state, { type: 'SOL_SET_THEME_PREF', themePref: 'lamp' }, DEFAULT_RULESET, pack);
    expect(switched.lifeSim?.config.themePref).toBe('lamp');
  });

  it('migrates RPG saves without injecting lifeSim and locks combat out of SoL', () => {
    const rpgMigrated = migrateGameState({
      version: 1,
      campaignId: 'legacy_rpg',
      rulesetId: 'classic_fantasy',
    });
    expect(rpgMigrated.gameMode).toBe('rpg');
    expect(rpgMigrated.lifeSim).toBeUndefined();

    const solMigrated = migrateGameState({
      version: 1,
      campaignId: 'legacy_sol',
      rulesetId: 'classic_fantasy',
      gameMode: 'slice_of_life',
    });
    expect(solMigrated.lifeSim).toBeDefined();
    expect(solMigrated.lifeSim?.slot).toBe('morning');

    const { state, pack } = makeSolState();
    const afterEncounter = dispatchGameAction(state, { type: 'START_ENCOUNTER' }, DEFAULT_RULESET, pack);
    expect(afterEncounter.combat).toBeNull();

    const lifeInit = createInitialLifeSimState(undefined, 123);
    expect(Object.keys(lifeInit.stats).sort()).toEqual(['charm', 'craft', 'empathy', 'fitness', 'wit']);
  });
});
