import { describe, expect, it } from 'vitest';
import { createDefaultLlmSettings } from '../data/llmDefaults';
import rawRuleset from '../data/mmorpg-ruleset.json';
import rawWorldPack from '../data/mmorpg-world-pack.json';
import {
  buildCampaignExportZip,
  buildRecruitedCompanionEntity,
  createInitialGameState,
  createOfflineCompactionDraft,
  createOfflineDirectorBeat,
  createOfflineExpandedNode,
  dispatchGameAction,
  findWorldNode,
  importCampaignFromZipBytes,
  migrateGameState,
  parseCompactionJson,
  parseDirectorBeatJson,
  parseExpandedNodeJson,
} from '../engine';
import { GameState, WorldPack, WorldPackSchema } from '../types/game';
import { Ruleset, RulesetSchema } from '../types/ruleset';

const RULESET: Ruleset = RulesetSchema.parse(rawRuleset);
const PACK: WorldPack = WorldPackSchema.parse(rawWorldPack) as WorldPack;

describe('Milestone 4: Living World, Story Arcs, Recruitment, Compaction & Zip Backups', () => {
  it('expands an uncharted Fog-of-War exit permanently and allows traveling back and forth', () => {
    let state = createInitialGameState(RULESET, PACK, { seed: 404 });
    const dungeon = PACK.nodes.find((n) => n.id === 'node_dungeon')!;
    const cryptExit = dungeon.exits.find((e) => e.toNodeId === 'node_rumor_crypt')!;
    expect(cryptExit.uncharted).toBe(true);

    const parsed = parseExpandedNodeJson(
      `{"name":"Sunken Incense Crypt","region":"Deep Roots","description":"Dust hangs above carved pillars.","safeZone":false,"nodeType":"dungeon","encounterMobIds":["mob_cavern_brute","mob_fake_invalid"],"encounterLabel":"Crypt Guard","hasChest":true,"rumorHookLabel":"Bronze Vault","rumorHookText":"Warm smoke leaks beneath the door."}`,
      {
        fromNode: dungeon,
        targetNodeId: 'node_rumor_crypt',
        exitLabel: cryptExit.label,
        pack: PACK,
      },
    );
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    // Invalid mob IDs must be filtered out safely
    expect(parsed.node.encounterTable[0].mobIds).toEqual(['mob_cavern_brute']);

    state = dispatchGameAction(
      state,
      {
        type: 'COMMIT_EXPANDED_NODE',
        node: parsed.node,
        fromNodeId: 'node_dungeon',
        travelMinutes: 15,
      },
      RULESET,
      PACK,
    );
    expect(state.currentNodeId).toBe('node_rumor_crypt');
    expect(state.dynamicNodes.length).toBe(1);
    expect(findWorldNode(PACK, state, 'node_dungeon')?.exits.find((e) => e.toNodeId === 'node_rumor_crypt')?.uncharted).toBe(false);

    // Offline fallback also produces valid return exit
    const offline = createOfflineExpandedNode({
      fromNode: parsed.node,
      targetNodeId: 'node_rumor_crypt_deep',
      exitLabel: 'Bronze Vault (Uncharted)',
      pack: PACK,
    });
    expect(offline.exits.some((e) => e.toNodeId === 'node_rumor_crypt')).toBe(true);
  });

  it('advances multi-part Story Arcs via Director Beat and marks arc completed', () => {
    let state = createInitialGameState(RULESET, PACK, { seed: 405 });
    const arc = state.storyArcs[0];
    expect(arc.status).toBe('active');

    const beat = parseDirectorBeatJson(
      `{"completed_summary":"Found incense trail at the arch.","consequence_flags":{"trail":"spotted"},"arc_completed":false,"next_stage":{"title":"Vault Seal","summary":"The bronze door awaits.","objective":"Break or pick the seal."}}`,
    );
    expect(beat.ok).toBe(true);
    if (!beat.ok) return;

    state = dispatchGameAction(
      state,
      {
        type: 'ADVANCE_STORY_ARC',
        arcId: arc.id,
        completedSummary: beat.completedSummary,
        consequenceFlags: beat.consequenceFlags,
        arcCompleted: beat.arcCompleted,
        nextStage: beat.nextStage,
      },
      RULESET,
      PACK,
    );
    expect(state.storyArcs[0].completedStageSummaries.length).toBe(1);
    expect(state.storyArcs[0].consequenceFlags.trail).toBe('spotted');
    expect(state.storyArcs[0].currentStage?.title).toBe('Vault Seal');

    const offlineEnd = createOfflineDirectorBeat(
      { ...state.storyArcs[0], completedStageSummaries: ['S1', 'S2'] },
      'Destroyed the cursed censer.',
    );
    expect(offlineEnd.arcCompleted).toBe(true);
  });

  it('recruits a Tier 2 companion auto-filling custom NPC sheet schema fields', () => {
    let state = createInitialGameState(RULESET, PACK, { seed: 406 });
    const settings = createDefaultLlmSettings();
    const schema = [
      ...settings.npcSheetSchema,
      {
        key: 'quirk',
        label: 'Speech Quirk',
        type: 'text' as const,
        defaultValue: 'Hums softly',
        required: false,
        uiPlacement: 'body' as const,
        cacheTier: 'static' as const,
        genInstruction: 'One short habit',
      },
    ];

    const companion = buildRecruitedCompanionEntity({
      id: 'npc_rec_lyra',
      name: 'Lyra',
      role: 'Healer',
      concept: 'Ex-lantern apprentice',
      schema,
      rawJson: `{"blurb":"Steady field medic.","voice":"Crisp and reassuring.","never":"Never panics in the dark.","quirk":"Counts heartbeats aloud","samples":["Hold still.","Light stays up."]}`,
      ruleset: RULESET,
      pack: PACK,
      level: 2,
      currentNodeId: state.currentNodeId,
    });

    expect(companion.tier).toBe(2);
    expect(companion.customFields?.quirk).toBe('Counts heartbeats aloud');
    expect(companion.derived.max_hp).toBeGreaterThan(0);

    state = dispatchGameAction(
      state,
      { type: 'RECRUIT_COMPANION', entity: companion, addToParty: true },
      RULESET,
      PACK,
    );
    expect(state.partyIds).toContain('npc_rec_lyra');
    expect(state.entities.npc_rec_lyra.gambits.length).toBeGreaterThan(0);
  });

  it('compacts oldest messages with Codex Sweep review gate honoring checked/unchecked items', () => {
    let state = createInitialGameState(RULESET, PACK, { seed: 407 });
    for (let i = 0; i < 6; i++) {
      state = dispatchGameAction(
        state,
        { type: 'SEND_FREEFORM_MESSAGE', text: `Log message ${i}`, targetId: 'party' },
        RULESET,
        PACK,
      );
    }
    const beforeLen = state.feed.length;
    const beforeCodex = state.codex.length;

    const parsed = parseCompactionJson(
      `{"chapter_summary":"Party prepared in town.","proposed_codex_facts":[{"title":"Kept Fact","category":"lore","summary":"Keep me.","keywords":["keep"]},{"title":"Dropped Fact","category":"rumor","summary":"Skip me.","keywords":["skip"]}],"proposed_npc_memories":[{"entityId":"npc_garrick","note":"Checked rations with Rowan."}]}`,
      state,
      3,
      beforeLen - 3,
    );
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    // User unchecks the second fact before confirming
    parsed.draft.proposedCodex[1].accepted = false;

    state = dispatchGameAction(
      state,
      { type: 'APPLY_COMPACTION', draft: parsed.draft },
      RULESET,
      PACK,
    );
    expect(state.chapterSummaries).toEqual(['Party prepared in town.']);
    expect(state.codex.length).toBe(beforeCodex + 1);
    expect(state.codex.some((c) => c.title === 'Kept Fact')).toBe(true);
    expect(state.codex.some((c) => c.title === 'Dropped Fact')).toBe(false);
    expect(state.entities.npc_garrick.memoryNotes?.some((m) => m.text.includes('Checked rations'))).toBe(true);

    const offline = createOfflineCompactionDraft(state, 2, state.feed.length - 2);
    expect(offline.usedOfflineFallback).toBe(true);
  });

  it('exports and imports a .zip bundle with Strip API Keys ON by default and preserves local keys', async () => {
    const state = createInitialGameState(RULESET, PACK, { seed: 408 });
    const llmSettings = createDefaultLlmSettings();
    llmSettings.profiles[0].apiKey = 'sk-or-secret-test-key';

    const { bytes, filename } = await buildCampaignExportZip({
      state,
      ruleset: RULESET,
      llmSettings,
      includeProfiles: true,
      stripApiKeys: true,
    });
    expect(filename.endsWith('.zip')).toBe(true);
    expect(bytes.length).toBeGreaterThan(100);

    // Import into environment with existing local API key -> key must be restored without exposing secret in zip
    const imported = await importCampaignFromZipBytes(bytes, llmSettings.profiles);
    expect(imported.strippedKeysDetected).toBe(true);
    expect(imported.state.campaignId).toBe(state.campaignId);
    expect(imported.importedProfiles?.[0].apiKey).toBe('sk-or-secret-test-key');

    // Import into clean environment -> apiKey must be empty string (stripped!)
    const importedClean = await importCampaignFromZipBytes(bytes, []);
    expect(importedClean.importedProfiles?.[0].apiKey).toBe('');

    // Legacy migration adds dynamicNodes, resolvedExitTargets, storyArcs
    const legacy = {
      ...state,
      dynamicNodes: undefined,
      resolvedExitTargets: undefined,
      storyArcs: undefined,
      previousState: null,
    } as unknown as Partial<GameState> & Pick<GameState, 'campaignId' | 'rulesetId' | 'version'>;
    const migrated = migrateGameState(legacy);
    expect(migrated.dynamicNodes).toEqual([]);
    expect(migrated.resolvedExitTargets).toEqual([]);
    expect(migrated.storyArcs).toEqual([]);
  });
});
