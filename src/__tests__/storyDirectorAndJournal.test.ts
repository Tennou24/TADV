import { describe, expect, it } from 'vitest';
import { createDefaultLlmSettings, resolveProfileForTask } from '../data/llmDefaults';
import rawRuleset from '../data/mmorpg-ruleset.json';
import rawWorldPack from '../data/mmorpg-world-pack.json';
import { createCustomWorldState, createEmptyWorldDraft, resolveWorldPackForState } from '../data/sandboxWorld';
import {
  applyQuestEventHook,
  buildCacheFirstMessages,
  buildDirectorCue,
  computeContractRewards,
  createInitialGameState,
  createOfflineArcHook,
  createOfflineLocalContracts,
  dispatchGameAction,
  expireOverdueContracts,
  parseLocalContractsJson,
  repairAndValidateTurnEnvelope,
} from '../engine';
import { WorldPack, WorldPackSchema } from '../types/game';
import { Ruleset, RulesetSchema } from '../types/ruleset';

const RULESET: Ruleset = RulesetSchema.parse(rawRuleset);
const PACK: WorldPack = WorldPackSchema.parse(rawWorldPack) as WorldPack;

function makeSandboxState() {
  const draft = createEmptyWorldDraft();
  draft.worldName = 'Ashport';
  draft.startingLocationName = 'Dockside Tavern';
  draft.startingNodeType = 'town';
  draft.startingSafeZone = true;
  draft.protagonist.name = 'Kael';
  const state = createCustomWorldState(draft, RULESET, { campaignId: 'camp_dir_test', seed: 99 });
  return { state, pack: resolveWorldPackForState(state, PACK) };
}

describe('Phase 4: Story Director, Clocks, Arcs & Dynamic Contracts', () => {
  it('deduplicates start_story_arc and advances arcs while resetting turnsSinceArcBeat', () => {
    let { state, pack } = makeSandboxState();

    const env = repairAndValidateTurnEnvelope(
      JSON.stringify({
        segments: [{ type: 'narration', text: 'A coded ledger surfaces behind the bar.' }],
        engine_ops: [
          {
            op: 'start_story_arc',
            title: 'Ledger of Tides',
            premise: 'Missing harbor manifests link officials to smugglers.',
            arcType: 'mystery',
            stageTitle: 'Harbor Whispers',
            objective: 'Inspect the dockmaster office.',
            deadlineDays: 5,
          },
          {
            op: 'start_story_arc',
            title: '  ledger of tides  ',
            premise: 'Duplicate should be skipped.',
            objective: 'Ignore me.',
          },
        ],
        turn_cost: 'action',
      }),
    );
    expect(env.ok).toBe(true);
    if (!env.ok) return;

    state = dispatchGameAction(state, { type: 'APPLY_LLM_TURN', envelope: env.envelope }, RULESET, pack);
    expect(state.storyArcs.length).toBe(1);
    expect(state.storyArcs[0].arcType).toBe('mystery');
    expect(state.storyArcs[0].deadlineDay).toBe(6);

    // Advance pacing counter artificially
    state = dispatchGameAction(state, { type: 'UPDATE_STORY_DIRECTOR', patch: { turnsSinceArcBeat: 7 } }, RULESET, pack);
    const arcId = state.storyArcs[0].id;

    const adv = repairAndValidateTurnEnvelope(
      JSON.stringify({
        segments: [{ type: 'narration', text: 'You find a wax-sealed invoice.' }],
        engine_ops: [
          {
            op: 'advance_story_arc',
            arcId,
            completedSummary: 'Copied the smuggled manifest.',
            addClue: 'Red Anchor seal appears on every shipment.',
            consequenceFlags: { harbor_alert: 'elevated' },
            nextStageTitle: 'Follow the Anchor',
            nextStageObjective: 'Trace the Red Anchor warehouse.',
          },
        ],
        turn_cost: 'action',
      }),
    );
    expect(adv.ok).toBe(true);
    if (!adv.ok) return;

    state = dispatchGameAction(state, { type: 'APPLY_LLM_TURN', envelope: adv.envelope }, RULESET, pack);
    expect(state.storyArcs[0].clues).toContain('Red Anchor seal appears on every shipment.');
    expect(state.storyArcs[0].consequenceFlags.harbor_alert).toBe('elevated');
    expect(state.storyArcs[0].currentStage?.title).toBe('Follow the Anchor');
    expect(state.storyDirector?.turnsSinceArcBeat).toBe(0);
  });

  it('creates dynamic contracts with engine-computed rewards, matches onEnemyKeywordKilled, and completes/turns in in Sandbox', () => {
    let { state, pack } = makeSandboxState();
    const expectedRewards = computeContractRewards(1, 'major');

    const createEnv = repairAndValidateTurnEnvelope(
      JSON.stringify({
        segments: [{ type: 'narration', text: 'The tavern keeper slips you a bounty note.' }],
        engine_ops: [
          {
            op: 'create_contract',
            title: 'Clear the Dock Raiders',
            description: 'Defeat raider scouts harassing cargo boats.',
            category: 'hunt',
            objectiveType: 'onEnemyKeywordKilled',
            targetLabel: 'Defeat 2 raiders',
            matchKeywords: ['raider', 'bandit'],
            requiredCount: 2,
            difficulty: 'major',
            autoAccept: true,
          },
        ],
        turn_cost: 'free',
      }),
    );
    expect(createEnv.ok).toBe(true);
    if (!createEnv.ok) return;

    state = dispatchGameAction(state, { type: 'APPLY_LLM_TURN', envelope: createEnv.envelope }, RULESET, pack);
    const quest = state.bounties[0];
    expect(quest).toBeTruthy();
    expect(quest.rewardGold).toBe(expectedRewards.rewardGold);
    expect(quest.rewardXp).toBe(expectedRewards.rewardXp);
    expect(quest.turnInMode).toBe('anywhere');

    // Keyword hook auto-progresses
    let hook = applyQuestEventHook(state.bounties, 'onEnemyKeywordKilled', 'Salt Raider Lookout', 1);
    expect(hook.bounties[0].progress).toBe(1);
    expect(hook.bounties[0].status).toBe('active');
    hook = applyQuestEventHook(hook.bounties, 'onEnemyKeywordKilled', 'Harbor Bandit', 1);
    expect(hook.bounties[0].progress).toBe(2);
    expect(hook.bounties[0].status).toBe('completed');

    // Turn in directly in Sandbox without needing a bounty board!
    const goldBefore = state.currencies.gold ?? 0;
    state = { ...state, bounties: hook.bounties };
    state = dispatchGameAction(state, { type: 'TURN_IN_BOUNTY', questId: quest.id }, RULESET, pack);
    expect(state.bounties[0].status).toBe('turned_in');
    expect(state.currencies.gold).toBe(goldBefore + expectedRewards.rewardGold);

    // Narrative complete_contract op also works cleanly
    const second = createOfflineLocalContracts(state, state.dynamicNodes[0])[0];
    state = dispatchGameAction(state, { type: 'ADD_CONTRACTS', contracts: [second] }, RULESET, pack);
    const addedId = state.bounties.find((q) => q.title === second.title)!.id;
    state = dispatchGameAction(state, { type: 'ACCEPT_BOUNTY', questId: addedId }, RULESET, pack);
    const completeEnv = repairAndValidateTurnEnvelope(
      JSON.stringify({
        segments: [{ type: 'narration', text: 'Job settled over a mug of cider.' }],
        engine_ops: [{ op: 'complete_contract', questId: addedId }],
        turn_cost: 'action',
      }),
    );
    expect(completeEnv.ok).toBe(true);
    if (!completeEnv.ok) return;
    state = dispatchGameAction(state, { type: 'APPLY_LLM_TURN', envelope: completeEnv.envelope }, RULESET, pack);
    expect(state.bounties.find((q) => q.id === addedId)?.status).toBe('turned_in');
  });

  it('expires overdue contracts cleanly on dawn rollover and supports offline arc hook', () => {
    const { state } = makeSandboxState();
    const arc = createOfflineArcHook(state, state.dynamicNodes[0]);
    expect(arc.title.length).toBeGreaterThan(3);

    const overdue = {
      id: 'q_old',
      templateId: 'dyn_old',
      title: 'Expired Delivery',
      description: 'Too late.',
      objectiveType: 'onMilestone' as const,
      targetId: 'pkg',
      targetLabel: 'Deliver package',
      progress: 0,
      requiredCount: 1,
      status: 'active' as const,
      rewardGold: 20,
      rewardXp: 30,
      createdDay: 1,
      expiresOnDay: 2,
      isDynamic: true,
    };
    const res = expireOverdueContracts([overdue], 3);
    expect(res.expired).toEqual(['Expired Delivery']);
    expect(res.bounties).toEqual([]);
  });

  it('tracks story clocks, clamps ticks, and injects director cues strictly in blk_volatile_tail without breaking BP1/BP2 cache', () => {
    let state = createInitialGameState(RULESET, PACK, { seed: 44 });
    const settings = createDefaultLlmSettings();
    const orProfile = resolveProfileForTask(settings, 'main_rp');

    const before = buildCacheFirstMessages({
      task: 'main_rp',
      state,
      ruleset: RULESET,
      pack: PACK,
      settings,
      profile: orProfile,
      userMessage: 'Look around town.',
      targetId: 'all',
    });

    // Add & fill a clock via engine ops (delta 99 must clamp to +3)
    const clkEnv = repairAndValidateTurnEnvelope(
      JSON.stringify({
        segments: [{ type: 'narration', text: 'Guards take notice of your cloak.' }],
        engine_ops: [
          {
            op: 'start_clock',
            label: 'City Watch Suspicion',
            kind: 'threat',
            segments: 4,
            onCompleteHint: 'Patrol closes the gate.',
          },
          {
            op: 'tick_clock',
            label: 'City Watch Suspicion',
            delta: 99,
          },
        ],
        turn_cost: 'action',
      }),
    );
    expect(clkEnv.ok).toBe(true);
    if (!clkEnv.ok) return;
    state = dispatchGameAction(state, { type: 'APPLY_LLM_TURN', envelope: clkEnv.envelope }, RULESET, PACK);
    expect(state.storyClocks?.[0].filled).toBe(3); // clamped to +3

    // Fill final segment -> completed trigger cue
    state = dispatchGameAction(state, { type: 'TICK_STORY_CLOCK', clockId: state.storyClocks![0].id, delta: 1 }, RULESET, PACK);
    expect(state.storyClocks?.[0].completed).toBe(true);

    // Update author note, pacing nudge, and arc cadence counter
    state = dispatchGameAction(
      state,
      {
        type: 'UPDATE_STORY_DIRECTOR',
        patch: {
          pacing: 'fast_paced',
          proseLength: 'short',
          dangerLevel: 'hardcore',
          turnsSinceArcBeat: 5,
          authorNote: 'Keep the watch patrol tense.',
          pendingNudge: 'plot_twist',
        },
      },
      RULESET,
      PACK,
    );

    const cue = buildDirectorCue(state);
    expect(cue).toContain('pacing=fast_paced');
    expect(cue).toContain('CLOCK TRIGGERED [City Watch Suspicion]');
    expect(cue).toContain('Keep the watch patrol tense.');
    expect(cue).toContain('arc_collapsed_arch');
    expect(cue).toContain('surprising complication');

    const after = buildCacheFirstMessages({
      task: 'main_rp',
      state,
      ruleset: RULESET,
      pack: PACK,
      settings,
      profile: orProfile,
      userMessage: 'Check the gate.',
      targetId: 'all',
      previousBlocks: before.blockBreakdown,
    });
    expect(after.prefixDiffs[0].changed).toBe(false);
    expect(after.prefixDiffs[1].changed).toBe(false);
    expect(after.prefixDiffs[after.prefixDiffs.length - 1].changed).toBe(true);
  });

  it('normalizes messy LLM create_contract payloads instead of skipping them and reports issue details on truly invalid ops', () => {
    let { state, pack } = makeSandboxState();

    const env = repairAndValidateTurnEnvelope(
      JSON.stringify({
        segments: [{ type: 'narration', text: 'A courier posts three new slips on the wall.' }],
        engine_ops: [
          {
            op: 'create_contract',
            title: 'Sweep the Sewers',
            summary: 'Drive out the feral rats beneath Market Street.',
            category: 'bounty',
            objectiveType: 'kill',
            target: 'Sewer Rats',
            matchKeywords: 'rat, vermin',
            requiredCount: '4',
            difficulty: 'Hard',
            giverName: null,
            expiresInDays: 99,
            autoAccept: 'true',
          },
          {
            op: 'create_contract',
            title: 'Missing Target Contract',
            description: 'Should fall back to title as targetLabel and drop unknown enums.',
            category: 'totally_custom',
            objectiveType: 'something_weird',
            difficulty: 'impossible',
            matchKeywords: null,
            requiredCount: 0,
            expiresInDays: null,
            autoAccept: null,
          },
          {
            op: 'create_contract',
            description: 'Missing title should still fail with diagnostic detail.',
          },
        ],
        turn_cost: 'free',
      }),
    );

    expect(env.ok).toBe(true);
    if (!env.ok) return;

    expect(env.envelope.engine_ops.length).toBe(2);
    expect(env.envelope.warnings.length).toBe(1);
    expect(env.envelope.warnings[0]).toContain('Skipped op "create_contract"');
    expect(env.envelope.warnings[0]).toContain('title');

    state = dispatchGameAction(state, { type: 'APPLY_LLM_TURN', envelope: env.envelope }, RULESET, pack);
    const first = state.bounties.find((q) => q.title === 'Sweep the Sewers');
    expect(first).toBeTruthy();
    expect(first?.category).toBe('hunt');
    expect(first?.objectiveType).toBe('onEnemyKeywordKilled');
    expect(first?.difficulty).toBe('major');
    expect(first?.targetLabel).toBe('Sewer Rats');
    expect(first?.matchKeywords).toEqual(['rat', 'vermin']);
    expect(first?.requiredCount).toBe(4);
    expect(first?.expiresOnDay).toBe(state.clock.day + 60);
    expect(first?.status).toBe('active');

    const second = state.bounties.find((q) => q.title === 'Missing Target Contract');
    expect(second).toBeTruthy();
    expect(second?.category).toBe('investigate');
    expect(second?.objectiveType).toBe('onMilestone');
    expect(second?.difficulty).toBe('standard');
    expect(second?.targetLabel).toBe('Missing Target Contract');
    expect(second?.requiredCount).toBe(1);

    const localParsed = parseLocalContractsJson(
      JSON.stringify({
        contracts: [
          {
            title: 'Escort the Salt Cart',
            description: 'Guard the wagon along the north road.',
            category: 'rescue',
            objectiveType: 'travel',
            target: 'North Road',
            matchKeywords: null,
            requiredCount: '2',
            difficulty: 'easy',
            giverName: null,
            expiresInDays: 45,
          },
        ],
      }),
      state,
    );
    expect(localParsed.ok).toBe(true);
    if (!localParsed.ok) return;
    expect(localParsed.contracts[0].category).toBe('escort');
    expect(localParsed.contracts[0].objectiveType).toBe('onNodeEntered');
    expect(localParsed.contracts[0].difficulty).toBe('minor');
    expect(localParsed.contracts[0].requiredCount).toBe(2);
    expect(localParsed.contracts[0].expiresOnDay).toBe(state.clock.day + 30);
  });
});

