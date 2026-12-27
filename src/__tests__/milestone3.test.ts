import { describe, expect, it } from 'vitest';
import { createDefaultLlmSettings, resolveProfileForTask } from '../data/llmDefaults';
import rawRuleset from '../data/mmorpg-ruleset.json';
import rawWorldPack from '../data/mmorpg-world-pack.json';
import {
  buildCacheFirstMessages,
  buildCharacterStaticXml,
  buildVoiceLock,
  createInitialGameState,
  dispatchGameAction,
  migrateGameState,
  repairAndValidateTurnEnvelope,
} from '../engine';
import { migrateLlmSettings } from '../store/llmSettings';
import { GameState, WorldPack, WorldPackSchema } from '../types/game';
import { Ruleset, RulesetSchema } from '../types/ruleset';

const RULESET: Ruleset = RulesetSchema.parse(rawRuleset);
const PACK: WorldPack = WorldPackSchema.parse(rawWorldPack) as WorldPack;

describe('Milestone 3: Anti-Bleed XML, Cache-First Prefix, JSON Repair, Never-Crash Ops', () => {
  it('builds deterministic entity-sorted XML envelopes, Voice Lock, and respects strict isolation', () => {
    const state = createInitialGameState(RULESET, PACK, { seed: 9 });
    const party = state.partyIds.map((id) => state.entities[id]);
    const xml = buildCharacterStaticXml(party, createDefaultLlmSettings().npcSheetSchema);

    const gIdx = xml.indexOf('id="npc_garrick"');
    const mIdx = xml.indexOf('id="npc_mira"');
    const rIdx = xml.indexOf('id="pc_rowan"');
    expect(gIdx).toBeGreaterThan(-1);
    expect(gIdx).toBeLessThan(mIdx);
    expect(mIdx).toBeLessThan(rIdx);
    expect(xml).toContain('<voice>');
    expect(xml).toContain('<never>');

    const voiceLock = buildVoiceLock(party);
    expect(voiceLock).toContain('VOICE LOCK —');
    expect(voiceLock).toContain('Garrick:');
  });

  it('builds Cache-First prefix stack with explicit cache_control only when safe', () => {
    const state = createInitialGameState(RULESET, PACK, { seed: 11 });
    const settings = createDefaultLlmSettings();
    const orProfile = resolveProfileForTask(settings, 'main_rp');

    const first = buildCacheFirstMessages({
      task: 'main_rp',
      state,
      ruleset: RULESET,
      pack: PACK,
      settings,
      profile: orProfile,
      userMessage: 'Look around the square.',
      targetId: 'all',
    });

    expect(first.hasExplicitCacheBreakpoints).toBe(true);
    expect(first.blockBreakdown[0].tier).toBe('static');
    expect(first.blockBreakdown[first.blockBreakdown.length - 1].tier).toBe('volatile');
    expect(first.blockBreakdown[first.blockBreakdown.length - 1].cacheable).toBe(false);

    // Second call with only volatile input changing must preserve BP1 & BP2 hashes
    const second = buildCacheFirstMessages({
      task: 'main_rp',
      state,
      ruleset: RULESET,
      pack: PACK,
      settings,
      profile: orProfile,
      userMessage: 'Wave at Innkeeper Bera.',
      targetId: 'amb_innkeeper',
      previousBlocks: first.blockBreakdown,
    });
    expect(second.prefixDiffs[0].changed).toBe(false);
    expect(second.prefixDiffs[1].changed).toBe(false);
    expect(second.prefixDiffs[second.prefixDiffs.length - 1].changed).toBe(true);

    // Rare one-shot task must NEVER attach explicit cache_control by default
    const oneShot = buildCacheFirstMessages({
      task: 'world_expansion',
      state,
      ruleset: RULESET,
      pack: PACK,
      settings,
      profile: orProfile,
      userMessage: 'Expand crypt.',
      targetId: 'all',
    });
    expect(oneShot.hasExplicitCacheBreakpoints).toBe(false);

    // Custom OAI-Compat profile has forwardCacheControl OFF by default
    const customProf = settings.profiles[1];
    expect(customProf.customOai.forwardCacheControl).toBe(false);
    const customBuilt = buildCacheFirstMessages({
      task: 'main_rp',
      state,
      ruleset: RULESET,
      pack: PACK,
      settings,
      profile: customProf,
      userMessage: 'Hi.',
      targetId: 'all',
    });
    expect(customBuilt.hasExplicitCacheBreakpoints).toBe(false);
  });

  it('repairs malformed JSON with jsonrepair and soft-skips bad ops without crashing', () => {
    const messy = `\`\`\`json
    {
      segments: [
        { type: "speech", speaker: "Garrick", speakerId: "npc_garrick", role: "Tank", text: "Stay behind my shield.", },
        { type: "bad_type", text: "ignored" }
      ],
      engine_ops: [
        { op: "grant_affinity", entityId: "npc_garrick", delta: 99 },
        { op: "nonexistent_op", foo: 1 }
      ],
      codex_ops: [
        { op: "record_fact", title: "Shield Pact", category: "lore", summary: "Garrick guards the gate.", keywords: ["gate"] }
      ],
      turn_cost: "free",
    }
    \`\`\``;

    const res = repairAndValidateTurnEnvelope(messy);
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.envelope.segments.length).toBe(1);
    expect(res.envelope.engine_ops.length).toBe(1);
    expect(res.envelope.codex_ops.length).toBe(1);
    expect(res.envelope.warnings.length).toBe(2);

    // Apply turn: affinity must clamp to +5, codex entry added
    const base = createInitialGameState(RULESET, PACK, { seed: 3 });
    const prevAff = base.entities.npc_garrick.affinity ?? 0;
    const applied = dispatchGameAction(
      base,
      { type: 'APPLY_LLM_TURN', envelope: res.envelope },
      RULESET,
      PACK,
    );
    expect(applied.entities.npc_garrick.affinity).toBe(prevAff + 5);
    expect(applied.codex.some((c) => c.title === 'Shield Pact')).toBe(true);
    expect(applied.feed.some((f) => f.kind === 'warning')).toBe(true);
  });

  it('handles bounded ad-hoc combat action, custom NPC fields, and safe migrations', () => {
    let state = createInitialGameState(RULESET, PACK, { seed: 21 });
    state = dispatchGameAction(
      state,
      { type: 'SET_ENTITY_FIELD', entityId: 'npc_garrick', key: 'quirk', value: 'Taps shield twice' },
      RULESET,
      PACK,
    );
    expect(state.entities.npc_garrick.customFields?.quirk).toBe('Taps shield twice');

    // Start combat & fire wildly excessive ad-hoc damage -> must clamp!
    state = dispatchGameAction(state, { type: 'TRAVEL', toNodeId: 'node_field' }, RULESET, PACK);
    state = dispatchGameAction(
      state,
      { type: 'START_ENCOUNTER', mobIds: ['mob_cavern_brute'] },
      RULESET,
      PACK,
    );
    const enemyId = Object.keys(state.combat?.enemies ?? {})[0];
    const beforeHp = state.combat!.enemies[enemyId].pools.hp;
    const maxSafe = state.entities.pc_rowan.level * RULESET.safetyBounds.maxAdHocDamagePerLevel;

    state = dispatchGameAction(
      state,
      {
        type: 'APPLY_LLM_TURN',
        envelope: {
          segments: [{ type: 'narration', text: 'A loose stalactite slams down!' }],
          engine_ops: [
            { op: 'ad_hoc_action', targetId: enemyId, damage: 999, description: 'Drop stalactite' },
          ],
          codex_ops: [],
          turn_cost: 'action',
          warnings: [],
        },
      },
      RULESET,
      PACK,
    );
    expect(state.combat!.enemies[enemyId].pools.hp).toBe(Math.max(0, beforeHp - maxSafe));

    // Legacy migration keeps existing saves valid
    const legacy = {
      ...state,
      chapterSummaries: undefined,
      campaignUsage: undefined,
      previousState: null,
    } as unknown as Partial<GameState> & Pick<GameState, 'campaignId' | 'rulesetId' | 'version'>;
    const migrated = migrateGameState(legacy);
    expect(migrated.chapterSummaries).toEqual([]);
    expect(migrated.campaignUsage.calls).toBe(0);

    expect(migrateLlmSettings(null).profiles.length).toBeGreaterThanOrEqual(2);
  });
});
