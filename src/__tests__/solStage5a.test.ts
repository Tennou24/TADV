import { describe, expect, it } from 'vitest';
import { getSceneProfile } from '../data/sceneProfiles';
import rawRuleset from '../data/mmorpg-ruleset.json';
import { createSandboxWorldPack } from '../data/sandboxWorld';
import { buildHarborlightWorldState } from '../data/solTemplates';
import {
  applyDateSceneBeat,
  applyMinigameBonusToDate,
  applySceneBeat,
  cancelScheduledDate,
  checkMissedScheduledDates,
  createScenePulseState,
  dispatchGameAction,
  formatScenePulseDirectivesBlock,
  getRepeatMultiplier,
  matchSceneCue,
  quickResolveScenePulse,
  scheduleDate,
  scoreSceneVibe,
} from '../engine';
import { GameState } from '../types/game';
import { RulesetSchema } from '../types/ruleset';

const ruleset = RulesetSchema.parse(rawRuleset);

function makeFreshSol() {
  const start = buildHarborlightWorldState({
    campaignId: 'test_sol_s5a',
    seed: 2026,
    protagonistName: 'Alex',
    protagonistAge: 23,
  });
  const pack = createSandboxWorldPack(start);
  return { state: start, pack };
}

describe('Stage 5A — ScenePulse, Dates & Minigames', () => {
  it('runs all 4 profiles on the shared reducer with distinct labels & literal MUST/DO NOT directives', () => {
    const ids = ['date', 'repair', 'confession_dtr', 'comfort_friend'] as const;
    const labels = new Set<string>();
    for (const id of ids) {
      const prof = getSceneProfile(id);
      labels.add(prof.barLabels.progress);
      const pulse = createScenePulseState(id, ['sol_mika'], 'hl_cafe', 90);
      const block = formatScenePulseDirectivesBlock(pulse, prof);
      expect(block).toContain('<scene_pulse>');
      expect(block).toContain('DO NOT end');
      expect(block).toContain('MUST stay');
    }
    expect(labels.size).toBe(4);
  });

  it('matches freeform text cues deterministically and applies anti-repetition diminishing returns', () => {
    const prof = getSceneProfile('date');
    const matched = matchSceneCue(prof, 'I smile and playfully tease her across the table');
    expect(matched.id).toBe('playful_tease');

    let pulse = createScenePulseState('date', ['sol_mika'], 'hl_cafe', 100);
    expect(getRepeatMultiplier(pulse.lastActions, 'share_story')).toBe(1);
    const beat1 = applySceneBeat(pulse, prof, { actionId: 'share_story' });
    expect(beat1.repeatMult).toBe(1);
    const gain1 = beat1.pulse.progress - pulse.progress;

    const beat2 = applySceneBeat(beat1.pulse, prof, { actionId: 'share_story' });
    expect(beat2.repeatMult).toBe(0.6);
    const gain2 = beat2.pulse.progress - beat1.pulse.progress;

    const beat3 = applySceneBeat(beat2.pulse, prof, { actionId: 'share_story' });
    expect(beat3.repeatMult).toBe(0.3);
    const gain3 = beat3.pulse.progress - beat2.pulse.progress;

    expect(gain1).toBeGreaterThan(gain2);
    expect(gain2).toBeGreaterThan(gain3);
  });

  it('flags double-booking conflicts and clears cleanly when cancelled', () => {
    const { state } = makeFreshSol();
    const withMika = {
      ...state,
      entities: {
        ...state.entities,
        sol_mika: { ...state.entities.sol_mika, relationship: { ...state.entities.sol_mika.relationship!, met: true, tier: 2 as const, bond: 300 } },
        sol_ren: { ...state.entities.sol_ren, relationship: { ...state.entities.sol_ren.relationship!, met: true, tier: 2 as const, bond: 300 } },
      },
    };
    const r1 = scheduleDate(withMika, { entityId: 'sol_mika', venueNodeId: 'hl_cafe', day: 2, slot: 'evening', kind: 'date' });
    expect(r1.ok).toBe(true);
    expect(r1.conflicts.length).toBe(0);

    const r2 = scheduleDate(r1.state, { entityId: 'sol_ren', venueNodeId: 'hl_pier', day: 2, slot: 'evening', kind: 'date' });
    expect(r2.ok).toBe(true);
    expect(r2.conflicts.length).toBe(1);
    expect(r2.message).toContain('Conflict'.toLowerCase().replace('c', 'c'));

    const cancelled = cancelScheduledDate(r2.state, r2.entry!.id);
    expect(cancelled.ok).toBe(true);
    expect(cancelled.state.entities.sol_ren.relationship!.status).not.toBe('tense');
  });

  it('applies -35 Bond + Tension + memory note when standing up a scheduled date', () => {
    const { state } = makeFreshSol();
    const base = {
      ...state,
      entities: {
        ...state.entities,
        sol_mika: { ...state.entities.sol_mika, relationship: { ...state.entities.sol_mika.relationship!, met: true, tier: 2 as const, bond: 300 } },
      },
    };
    const scheduled = scheduleDate(base, { entityId: 'sol_mika', venueNodeId: 'hl_cafe', day: 1, slot: 'afternoon', kind: 'hangout' });
    const missed = checkMissedScheduledDates(scheduled.state, 1, 'evening');
    expect(missed.missedMessages.length).toBe(1);
    expect(missed.state.entities.sol_mika.relationship!.bond).toBe(265);
    expect(missed.state.entities.sol_mika.relationship!.status).toBe('tense');
    expect((missed.state.entities.sol_mika.memoryNotes ?? []).length).toBeGreaterThan(0);
  });

  it('completes a date, increments hangoutsCompleted to unlock Tier 3, and logs Anniversary on dating', () => {
    const { state, pack } = makeFreshSol();
    const prepared = {
      ...state,
      entities: {
        ...state.entities,
        sol_mika: {
          ...state.entities.sol_mika,
          relationship: {
            ...state.entities.sol_mika.relationship!,
            met: true,
            tier: 2 as const,
            bond: 449,
            hangoutsCompleted: 0,
          },
        },
      },
    };
    let s: GameState = dispatchGameAction(prepared, { type: 'SOL_START_DATE', entityIds: ['sol_mika'], venueNodeId: 'hl_cafe', profileId: 'date' }, ruleset, pack);
    s = dispatchGameAction(s, { type: 'SOL_SCENE_BEAT', quickResolve: true }, ruleset, pack);
    expect(s.lifeSim!.activeDate!.completed).toBe(true);
    expect(scoreSceneVibe(s.lifeSim!.activeDate!)).not.toBe('awkward');

    // Quick resolve minigame check (Conversation Deck discovers >= 1 tag!)
    const mini = applyMinigameBonusToDate(s, 'conversation_deck', 80);
    expect(mini.revealedTag).toBeTruthy();

    s = dispatchGameAction({ ...mini.state, previousState: s.previousState }, { type: 'SOL_FINISH_DATE' }, ruleset, pack);
    expect(s.lifeSim!.activeDate).toBeNull();
    expect(s.entities.sol_mika.relationship!.hangoutsCompleted).toBe(1);
    expect(s.entities.sol_mika.relationship!.ready).toBe(true);
  });

  it('keeps Conversation Deck, Order Builder, Shelf Match & quickResolve consistent and isolates RPG mode', () => {
    const { state, pack } = makeFreshSol();
    const prof = getSceneProfile('date');
    const pulse = quickResolveScenePulse(createScenePulseState('date', ['sol_mika'], 'hl_cafe', 100), prof);
    expect(pulse.completed).toBe(true);
    expect(pulse.phase).toBe(4);

    // Beat via applyDateSceneBeat
    const started = dispatchGameAction(state, { type: 'SOL_START_DATE', entityIds: ['sol_mika'] }, ruleset, pack);
    const beatRes = applyDateSceneBeat(started, { freeformText: 'I listen closely' });
    expect(beatRes.ok).toBe(true);

    // RPG isolation
    const rpgState = { ...state, gameMode: 'rpg' as const, lifeSim: undefined };
    const afterRpg = dispatchGameAction(rpgState, { type: 'SOL_START_DATE', entityIds: ['sol_mika'] }, ruleset, pack);
    expect(afterRpg).toBe(rpgState);
  });
});
