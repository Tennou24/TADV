import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDefaultLlmSettings, resolveProfileForTask } from '../data/llmDefaults';
import rawRuleset from '../data/mmorpg-ruleset.json';
import rawWorldPack from '../data/mmorpg-world-pack.json';
import {
  ALTERNATING_JSON_REMINDER,
  STRICT_USER_OPENER,
  applyPromptPostProcessing,
  buildCacheFirstMessages,
  buildCharacterStaticXml,
  buildConversationTurns,
  buildHistoryChunks,
  buildVoiceLock,
  callLlmChatCompletion,
  createCodexEntry,
  createInitialGameState,
  dispatchGameAction,
  executeBoundedAdHocAction,
  matchRelevantCodex,
  migrateGameState,
  parseSseResponseBody,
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

    // Mid-battle LLM ad_hoc_action is skipped because battles are strictly played inside BattleStage.
    const blocked = dispatchGameAction(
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
    expect(blocked.combat!.enemies[enemyId].pools.hp).toBe(beforeHp);

    // Direct engine helper executeBoundedAdHocAction still strictly clamps damage.
    const adHocRes = executeBoundedAdHocAction(
      state,
      'pc_rowan',
      enemyId,
      999,
      'Drop stalactite',
      undefined,
      undefined,
      RULESET,
      PACK,
    );
    expect(adHocRes.state.combat!.enemies[enemyId].pools.hp).toBe(Math.max(0, beforeHp - maxSafe));
    state = { ...adHocRes.state, previousState: null };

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

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('freezes history chunks past 24 entries, caps explicit breakpoints at 4, and handles legacy templates', () => {
    const base = createInitialGameState(RULESET, PACK, { seed: 42 });
    const settings = createDefaultLlmSettings();
    const orProfile = resolveProfileForTask(settings, 'main_rp');

    const longFeed = Array.from({ length: 30 }, (_, idx) => ({
      id: `f_${idx + 1}`,
      timestampDay: 1,
      timestampTime: '09:00',
      kind: 'narration' as const,
      text: `Beat ${idx + 1}: ` + 'The wind shifts across the flagstones as lanterns flicker along the ridge. '.repeat(2),
    }));
    const stateA = { ...base, feed: longFeed };
    const chunksA = buildHistoryChunks(stateA);
    expect(chunksA.frozenChunks.length).toBeGreaterThanOrEqual(2);

    const stateB = {
      ...stateA,
      feed: [
        ...longFeed,
        {
          id: 'f_31',
          timestampDay: 1,
          timestampTime: '09:02',
          kind: 'speech' as const,
          text: 'Step toward the brazier.',
        },
      ],
    };
    const chunksB = buildHistoryChunks(stateB);
    expect(chunksB.frozenChunks).toEqual(chunksA.frozenChunks);
    expect(chunksB.recentChunk).toContain('Step toward the brazier.');

    const builtA = buildCacheFirstMessages({
      task: 'main_rp',
      state: stateA,
      ruleset: RULESET,
      pack: PACK,
      settings,
      profile: orProfile,
      userMessage: 'Look up.',
      targetId: 'all',
    });
    const builtB = buildCacheFirstMessages({
      task: 'main_rp',
      state: stateB,
      ruleset: RULESET,
      pack: PACK,
      settings,
      profile: orProfile,
      userMessage: 'Look down.',
      targetId: 'all',
      previousBlocks: builtA.blockBreakdown,
    });

    // Frozen history hash must remain identical after appending entry 31 (past 24 entries!)
    const histDiff = builtB.prefixDiffs.find((d) => d.blockId === 'blk_history');
    expect(histDiff?.changed).toBe(false);
    expect(builtB.cacheableEstTokens).toBeGreaterThan(0);
    expect(builtB.cacheableEstTokens).toBeLessThan(builtB.totalEstTokens);

    // Count total explicit cache_control breakpoints across all messages (must never exceed 4)
    const countBreakpoints = (msgs: typeof builtB.messages) =>
      msgs.reduce((sum, m) => {
        if (!Array.isArray(m.content)) return sum;
        return sum + m.content.filter((p) => Boolean(p.cache_control)).length;
      }, 0);
    expect(countBreakpoints(builtB.messages)).toBeLessThanOrEqual(4);
    expect(countBreakpoints(builtB.messages)).toBe(4);

    // Legacy saved template (no {{history_recent}} block) must still split frozen chunks from uncached tail
    const legacySettings = {
      ...settings,
      promptBlocksByTask: {
        ...settings.promptBlocksByTask,
        main_rp: settings.promptBlocksByTask.main_rp
          .filter((b) => b.id !== 'blk_history_recent')
          .map((b) =>
            b.id === 'blk_history'
              ? { ...b, content: 'CHAPTER SUMMARIES:\n{{chapter_summaries}}\n\nRECENT TIMELINE:\n{{history_log}}' }
              : b,
          ),
      },
    };
    const legacyA = buildCacheFirstMessages({
      task: 'main_rp',
      state: stateA,
      ruleset: RULESET,
      pack: PACK,
      settings: legacySettings,
      profile: orProfile,
      userMessage: 'Check map.',
      targetId: 'all',
    });
    const legacyB = buildCacheFirstMessages({
      task: 'main_rp',
      state: stateB,
      ruleset: RULESET,
      pack: PACK,
      settings: legacySettings,
      profile: orProfile,
      userMessage: 'Check bag.',
      targetId: 'all',
      previousBlocks: legacyA.blockBreakdown,
    });
    expect(legacyB.prefixDiffs.find((d) => d.blockId === 'blk_history')?.changed).toBe(false);
    expect(legacyB.blockBreakdown.some((b) => b.id === 'blk_history_recent' && !b.cacheable)).toBe(true);
    const historyMsg = legacyB.messages[2];
    expect(Array.isArray(historyMsg.content)).toBe(true);
    if (Array.isArray(historyMsg.content)) {
      const tailPart = historyMsg.content[historyMsg.content.length - 1];
      expect(tailPart.text).toContain('Step toward the brazier.');
      expect(tailPart.cache_control).toBeUndefined();
    }
  });

  it('sorts pinned codex by creation ID so new pinned facts append instead of shifting BP1', () => {
    const first = createCodexEntry([], {
      title: 'Iron Crown',
      category: 'lore',
      summary: 'Ancient seal.',
      keywords: ['crown'],
      linkedEntityIds: [],
      visibility: 'player',
      pinned: true,
    }, 1);
    const second = createCodexEntry(first.entries, {
      title: 'Salt Gate',
      category: 'location',
      summary: 'Eastern harbor.',
      keywords: ['gate'],
      linkedEntityIds: [],
      visibility: 'player',
      pinned: true,
    }, first.nextIdCounter);

    // createCodexEntry prepends internally, but matchRelevantCodex returns append-only creation order
    const matched = matchRelevantCodex(second.entries, { activeEntityIds: [], recentText: '' });
    expect(matched.pinned.map((c) => c.title)).toEqual(['Iron Crown', 'Salt Gate']);
  });

  it('handles OpenRouter auto mode, Claude-only 1h TTL, DeepSeek cache metrics, and non-streaming stream_options', async () => {
    const state = createInitialGameState(RULESET, PACK, { seed: 7 });
    const settings = createDefaultLlmSettings();

    // Gemini with 1h TTL in explicit mode must NOT emit ttl: '1h'
    const geminiExplicit = {
      ...settings.profiles[0],
      model: 'google/gemini-2.5-flash',
      openrouter: { ...settings.profiles[0].openrouter, cachingMode: 'explicit' as const, ttl: '1h' as const },
    };
    const gBuilt = buildCacheFirstMessages({
      task: 'main_rp',
      state,
      ruleset: RULESET,
      pack: PACK,
      settings,
      profile: geminiExplicit,
      userMessage: 'Wait.',
      targetId: 'all',
    });
    const firstPart = Array.isArray(gBuilt.messages[0].content) ? gBuilt.messages[0].content[0] : null;
    expect(firstPart?.cache_control).toEqual({ type: 'ephemeral' });

    // Claude with 1h TTL in explicit mode keeps ttl: '1h'
    const claudeExplicit = {
      ...geminiExplicit,
      model: 'anthropic/claude-sonnet-4.5',
    };
    const cBuilt = buildCacheFirstMessages({
      task: 'main_rp',
      state,
      ruleset: RULESET,
      pack: PACK,
      settings,
      profile: claudeExplicit,
      userMessage: 'Wait.',
      targetId: 'all',
    });
    const claudeFirstPart = Array.isArray(cBuilt.messages[0].content) ? cBuilt.messages[0].content[0] : null;
    expect(claudeFirstPart?.cache_control).toEqual({ type: 'ephemeral', ttl: '1h' });

    const seenPayloads: Record<string, unknown>[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
      seenPayloads.push(JSON.parse(String(init?.body ?? '{}')));
      return new Response(
        JSON.stringify({
          choices: [{ finish_reason: 'stop', message: { content: '{"segments":[{"type":"narration","text":"OK"}],"turn_cost":"free"}' } }],
          usage: {
            prompt_tokens: 1500,
            completion_tokens: 20,
            total_tokens: 1520,
            prompt_cache_hit_tokens: 900,
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }));

    // OpenRouter auto mode on Claude -> top-level cache_control, no per-block markers
    const claudeAuto = {
      ...claudeExplicit,
      apiKey: 'test-key',
      openrouter: { ...claudeExplicit.openrouter, cachingMode: 'auto' as const, ttl: '1h' as const },
    };
    const claudeAutoPrompt = buildCacheFirstMessages({
      task: 'main_rp',
      state,
      ruleset: RULESET,
      pack: PACK,
      settings,
      profile: claudeAuto,
      userMessage: 'Hello.',
      targetId: 'all',
    });
    expect(claudeAutoPrompt.hasExplicitCacheBreakpoints).toBe(false);
    expect(claudeAutoPrompt.useAutoCache).toBe(true);
    const claudeRes = await callLlmChatCompletion({
      profile: claudeAuto,
      task: 'main_rp',
      campaignId: 'camp_1',
      ...claudeAutoPrompt,
    });
    expect(seenPayloads[0].cache_control).toEqual({ type: 'ephemeral', ttl: '1h' });
    expect(claudeRes.usage.cachedReadTokens).toBe(900);
    expect(claudeRes.usage.freshInputTokens).toBe(600);

    // OpenRouter auto mode on Gemini -> NO top-level cache_control (uses free implicit caching)
    const geminiAuto = { ...claudeAuto, model: 'google/gemini-2.5-flash' };
    const geminiAutoPrompt = buildCacheFirstMessages({
      task: 'main_rp',
      state,
      ruleset: RULESET,
      pack: PACK,
      settings,
      profile: geminiAuto,
      userMessage: 'Hello.',
      targetId: 'all',
    });
    await callLlmChatCompletion({
      profile: geminiAuto,
      task: 'main_rp',
      campaignId: 'camp_1',
      ...geminiAutoPrompt,
    });
    expect(seenPayloads[1].cache_control).toBeUndefined();

    // Custom OAI non-streaming must NOT send stream_options even when includeUsage is true
    const customProf = settings.profiles[1];
    const customPrompt = buildCacheFirstMessages({
      task: 'main_rp',
      state,
      ruleset: RULESET,
      pack: PACK,
      settings,
      profile: customProf,
      userMessage: 'Hi.',
      targetId: 'all',
    });
    await callLlmChatCompletion({
      profile: customProf,
      task: 'main_rp',
      campaignId: 'camp_1',
      ...customPrompt,
    });
    expect(seenPayloads[2].stream_options).toBeUndefined();
  });

  it('keeps implicit-cache timeline byte-for-byte append-only across rollovers and captures x-request-id + rawUsage', async () => {
    const base = createInitialGameState(RULESET, PACK, { seed: 99 });
    const settings = createDefaultLlmSettings();
    const customProf = settings.profiles[1];

    const chunkLine = (idx: number) => ({
      id: `f_${idx + 1}`,
      timestampDay: 1,
      timestampTime: '09:00',
      kind: 'narration' as const,
      text: `Entry ${idx + 1}: ` + 'Amber lanterns sway above the wet cobblestone square as watchmen change posts. '.repeat(2),
    });

    // Build feed right before a rollover (one chunk frozen, next chunk almost full)
    let beforeFeed = Array.from({ length: 18 }, (_, i) => chunkLine(i));
    while (buildHistoryChunks({ ...base, feed: beforeFeed }).frozenChunks.length < 1) {
      beforeFeed = [...beforeFeed, chunkLine(beforeFeed.length)];
    }
    const frozenCountBefore = buildHistoryChunks({ ...base, feed: beforeFeed }).frozenChunks.length;
    let afterFeed = [...beforeFeed];
    while (buildHistoryChunks({ ...base, feed: afterFeed }).frozenChunks.length <= frozenCountBefore) {
      afterFeed = [...afterFeed, chunkLine(afterFeed.length)];
    }
    // Add one extra entry after rollover so tail is non-empty too
    afterFeed = [...afterFeed, chunkLine(afterFeed.length)];

    const beforeState = { ...base, feed: beforeFeed };
    const afterState = { ...base, feed: afterFeed };

    const builtBefore = buildCacheFirstMessages({
      task: 'main_rp',
      state: beforeState,
      ruleset: RULESET,
      pack: PACK,
      settings,
      profile: customProf,
      userMessage: 'Wait.',
      targetId: 'all',
    });
    const builtAfter = buildCacheFirstMessages({
      task: 'main_rp',
      state: afterState,
      ruleset: RULESET,
      pack: PACK,
      settings,
      profile: customProf,
      userMessage: 'Look.',
      targetId: 'all',
      previousBlocks: builtBefore.blockBreakdown,
    });

    // Under implicit caching (custom_oai), each frozen chunk is emitted as its own immutable message
    // so input[0] never mutates on subsequent turns, and the concatenated history remains a strict prefix
    // with no FROZEN TIMELINE / RECENT TIMELINE heading shifts.
    const beforeHistMsgs = builtBefore.messages.slice(2, -1).map((m) => String(m.content));
    const afterHistMsgs = builtAfter.messages.slice(2, -1).map((m) => String(m.content));
    expect(beforeHistMsgs.length).toBeGreaterThanOrEqual(2);
    expect(afterHistMsgs.length).toBeGreaterThan(beforeHistMsgs.length);
    expect(afterHistMsgs[0]).toBe(beforeHistMsgs[0]);
    const beforeHistText = beforeHistMsgs.join('\n');
    const afterHistText = afterHistMsgs.join('\n');
    expect(afterHistText.startsWith(beforeHistText)).toBe(true);
    expect(afterHistText).not.toContain('RECENT TIMELINE:');
    expect(afterHistText).not.toContain('FROZEN TIMELINE:');

    // Frozen history diff must be flagged as appended (not broken/changed!)
    const histDiff = builtAfter.prefixDiffs.find((d) => d.blockId === 'blk_history');
    expect(histDiff?.appended).toBe(true);
    expect(histDiff?.changed).toBe(false);

    // Same byte-for-byte guarantee for legacy saved templates (no {{history_recent}})
    const legacySettings = {
      ...settings,
      promptBlocksByTask: {
        ...settings.promptBlocksByTask,
        main_rp: settings.promptBlocksByTask.main_rp
          .filter((b) => b.id !== 'blk_history_recent')
          .map((b) =>
            b.id === 'blk_history'
              ? { ...b, content: 'CHAPTER SUMMARIES:\n{{chapter_summaries}}\n\nRECENT TIMELINE:\n{{history_log}}' }
              : b,
          ),
      },
    };
    const legacyBefore = buildCacheFirstMessages({
      task: 'main_rp',
      state: beforeState,
      ruleset: RULESET,
      pack: PACK,
      settings: legacySettings,
      profile: customProf,
      userMessage: 'Wait.',
      targetId: 'all',
    });
    const legacyAfter = buildCacheFirstMessages({
      task: 'main_rp',
      state: afterState,
      ruleset: RULESET,
      pack: PACK,
      settings: legacySettings,
      profile: customProf,
      userMessage: 'Look.',
      targetId: 'all',
      previousBlocks: legacyBefore.blockBreakdown,
    });
    const legacyBeforeHist = legacyBefore.messages.slice(2, -1).map((m) => String(m.content)).join('\n');
    const legacyAfterHist = legacyAfter.messages.slice(2, -1).map((m) => String(m.content)).join('\n');
    expect(String(legacyAfter.messages[2].content)).toBe(String(legacyBefore.messages[2].content));
    expect(legacyAfterHist.startsWith(legacyBeforeHist)).toBe(true);

    // Verify x-request-id, rawUsage, and input_tokens_details.cached_tokens are captured
    const rawUsageObj = {
      prompt_tokens: 5212,
      completion_tokens: 140,
      total_tokens: 5352,
      input_tokens_details: { cached_tokens: 4200 },
    };
    vi.stubGlobal('fetch', vi.fn(async () => new Response(
      JSON.stringify({
        choices: [{ finish_reason: 'stop', message: { content: '{"segments":[{"type":"narration","text":"OK"}],"turn_cost":"free"}' } }],
        usage: rawUsageObj,
      }),
      {
        status: 200,
        headers: {
          'Content-Type': 'application/json',
          'x-request-id': 'gw_test_12345',
        },
      },
    )));
    const res = await callLlmChatCompletion({
      profile: customProf,
      task: 'main_rp',
      campaignId: 'camp_1',
      ...builtAfter,
    });
    expect(res.inspector.requestId).toBe('gw_test_12345');
    expect(res.inspector.rawUsage).toEqual(rawUsageObj);
    expect(res.usage.cachedReadTokens).toBe(4200);
    expect(res.usage.freshInputTokens).toBe(1012);
  });

  it('supports OpenAI Responses API (/responses) with merged instructions, accurate usage, and reasoning mapping', async () => {
    const state = createInitialGameState(RULESET, PACK, { seed: 101 });
    const settings = createDefaultLlmSettings();
    const responsesProfile = {
      ...settings.profiles[1],
      baseUrl: 'https://api.modelgo.ai/v1',
      apiKey: 'mgk_test',
      model: 'gemini-helium',
      structuredOutputMode: 'json_object' as const,
      frequencyPenalty: 0.2,
      presencePenalty: 0.1,
      extraBodyJson: '{"reasoning_effort":"low"}',
      customOai: {
        ...settings.profiles[1].customOai,
        apiProtocol: 'responses' as const,
        promptCacheKey: true,
      },
    };

    const built = buildCacheFirstMessages({
      task: 'main_rp',
      state,
      ruleset: RULESET,
      pack: PACK,
      settings,
      profile: responsesProfile,
      userMessage: 'Look across the skybridge.',
      targetId: 'all',
    });

    let capturedUrl = '';
    let capturedBody: Record<string, unknown> = {};
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      capturedUrl = url;
      capturedBody = JSON.parse(String(init?.body ?? '{}'));
      return new Response(
        JSON.stringify({
          status: 'completed',
          output: [
            { type: 'reasoning', summary: [] },
            {
              type: 'message',
              content: [
                { type: 'output_text', text: '{"segments":[{"type":"narration","text":"Clear horizon."}],"turn_cost":"free"}' },
              ],
            },
          ],
          usage: {
            input_tokens: 7200,
            output_tokens: 450,
            total_tokens: 7650,
            input_tokens_details: { cached_tokens: 5100 },
            output_tokens_details: { reasoning_tokens: 200 },
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json', 'x-request-id': 'gw_resp_1' } },
      );
    }));

    const res = await callLlmChatCompletion({
      profile: responsesProfile,
      task: 'main_rp',
      campaignId: 'camp_resp',
      ...built,
    });

    expect(res.ok).toBe(true);
    expect(capturedUrl).toBe('https://api.modelgo.ai/v1/responses');
    expect(typeof capturedBody.instructions).toBe('string');
    expect(String(capturedBody.instructions)).toContain('ACTIVE CAST');
    expect(Array.isArray(capturedBody.input)).toBe(true);
    expect(capturedBody.messages).toBeUndefined();
    expect(capturedBody.max_output_tokens).toBe(responsesProfile.maxTokens);
    expect(capturedBody.max_tokens).toBeUndefined();
    expect(capturedBody.text).toEqual({ format: { type: 'json_object' } });
    expect(capturedBody.response_format).toBeUndefined();
    expect(capturedBody.frequency_penalty).toBeUndefined();
    expect(capturedBody.presence_penalty).toBeUndefined();
    expect(capturedBody.prompt_cache_key).toBe('camp_resp:main_rp');
    expect(capturedBody.reasoning).toEqual({ effort: 'low' });
    expect(capturedBody.reasoning_effort).toBeUndefined();

    expect(res.rawText).toContain('Clear horizon.');
    expect(res.usage.cachedReadTokens).toBe(5100);
    expect(res.usage.freshInputTokens).toBe(2100); // NOT double-counted!
    expect(res.usage.reasoningTokens).toBe(200);
    expect(res.usage.hitRatePct).toBe(71);
    expect(res.inspector.requestId).toBe('gw_resp_1');
  });

  it('supports Google Gemini Native (:generateContent) with x-goog-api-key, systemInstruction, and usageMetadata', async () => {
    const state = createInitialGameState(RULESET, PACK, { seed: 102 });
    const settings = createDefaultLlmSettings();
    const geminiProfile = {
      ...settings.profiles[1],
      baseUrl: 'https://api.modelgo.ai/v1',
      apiKey: 'mgk_gemini_test',
      model: 'gemini-helium',
      structuredOutputMode: 'json_schema' as const,
      extraBodyJson: '{"reasoning_effort":"low","cachedContent":"should_strip","store":false}',
      customOai: {
        ...settings.profiles[1].customOai,
        apiProtocol: 'gemini_native' as const,
        promptCacheKey: true,
      },
    };

    const built = buildCacheFirstMessages({
      task: 'main_rp',
      state,
      ruleset: RULESET,
      pack: PACK,
      settings,
      profile: geminiProfile,
      userMessage: 'Check the rooftop barometer.',
      targetId: 'all',
    });

    let capturedUrl = '';
    let capturedHeaders: Record<string, string> = {};
    let capturedBody: Record<string, unknown> = {};
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      capturedUrl = url;
      capturedHeaders = (init?.headers ?? {}) as Record<string, string>;
      capturedBody = JSON.parse(String(init?.body ?? '{}'));
      return new Response(
        JSON.stringify({
          candidates: [
            {
              finishReason: 'STOP',
              content: {
                role: 'model',
                parts: [
                  { thought: true, text: 'Internal reasoning step' },
                  { text: '{"segments":[{"type":"narration","text":"Pressure is steady."}],"turn_cost":"free"}' },
                ],
              },
            },
          ],
          usageMetadata: {
            promptTokenCount: 8564,
            cachedContentTokenCount: 5270,
            candidatesTokenCount: 420,
            thoughtsTokenCount: 310,
            totalTokenCount: 9294,
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json', 'x-request-id': 'gw_gem_1' } },
      );
    }));

    const res = await callLlmChatCompletion({
      profile: geminiProfile,
      task: 'main_rp',
      campaignId: 'camp_gem',
      ...built,
    });

    expect(res.ok).toBe(true);
    expect(capturedUrl).toBe('https://api.modelgo.ai/v1beta/models/gemini-helium:generateContent');
    expect(capturedHeaders['x-goog-api-key']).toBe('mgk_gemini_test');
    expect(capturedHeaders.Authorization).toBeUndefined();
    expect(capturedBody.systemInstruction).toBeTruthy();
    expect(Array.isArray(capturedBody.contents)).toBe(true);
    expect(capturedBody.cachedContent).toBeUndefined();
    expect(capturedBody.store).toBeUndefined();
    expect(capturedBody.prompt_cache_key).toBeUndefined();
    const genCfg = capturedBody.generationConfig as Record<string, unknown>;
    expect(genCfg.responseMimeType).toBe('application/json');
    expect(genCfg.responseSchema).toBeTruthy();
    expect(genCfg.thinkingConfig).toEqual({ thinkingLevel: 'LOW' });

    expect(res.rawText).toContain('Pressure is steady.');
    expect(res.rawText).not.toContain('Internal reasoning step');
    expect(res.finishReason).toBe('stop');
    expect(res.usage.cachedReadTokens).toBe(5270);
    expect(res.usage.freshInputTokens).toBe(3294);
    expect(res.usage.outputTokens).toBe(730);
    expect(res.usage.reasoningTokens).toBe(310);
    expect(res.usage.hitRatePct).toBe(62);
    expect(res.inspector.requestId).toBe('gw_gem_1');
    expect(res.inspector.rawUsage?.cachedContentTokenCount).toBe(5270);
    expect(res.inspector.headers['x-goog-api-key']).toBe('••••');
  });

  it('replays history as immutable alternating user/assistant turns under Semi-strict & Strict post-processing', async () => {
    const base = createInitialGameState(RULESET, PACK, { seed: 42 });
    const player = base.partyIds.map((id) => base.entities[id]).find((e) => e?.isPlayer)!;
    const mira = base.entities.npc_mira;
    const settings = createDefaultLlmSettings();

    // Unit-check applyPromptPostProcessing across modes
    const sample = [
      { role: 'system' as const, content: 'Sys A' },
      { role: 'system' as const, content: 'Sys B' },
      { role: 'assistant' as const, content: 'Opening narration.' },
      { role: 'system' as const, content: 'Mid-chat note.' },
      { role: 'user' as const, content: 'Hello.' },
      { role: 'user' as const, content: 'Anyone there?' },
    ];
    expect(applyPromptPostProcessing(sample, 'none')).toBe(sample);
    const mergedOnly = applyPromptPostProcessing(sample, 'merge');
    expect(mergedOnly.map((m) => m.role)).toEqual(['system', 'assistant', 'system', 'user']);
    const semiStrict = applyPromptPostProcessing(sample, 'semi_strict');
    expect(semiStrict.map((m) => m.role)).toEqual(['system', 'assistant', 'user']);
    expect(String(semiStrict[2].content)).toContain('Mid-chat note.');
    const strict = applyPromptPostProcessing(sample, 'strict');
    expect(strict.map((m) => m.role)).toEqual(['system', 'user', 'assistant', 'user']);
    expect(strict[1].content).toBe(STRICT_USER_OPENER);

    // Multi-turn cache prefix stability under Strict post-processing
    const makePlayerEntry = (id: string, text: string) => ({
      id,
      timestampDay: 1,
      timestampTime: '09:00',
      kind: 'speech' as const,
      text,
      speaker: {
        id: player.id,
        name: player.name,
        role: player.role,
        monogram: player.monogram,
        accentColor: player.accentColor,
      },
    });
    const makeNpcEntry = (id: string, text: string) => ({
      id,
      timestampDay: 1,
      timestampTime: '09:01',
      kind: 'speech' as const,
      text,
      speaker: {
        id: mira.id,
        name: mira.name,
        role: mira.role,
        monogram: mira.monogram,
        accentColor: mira.accentColor,
        emotion: 'warm',
      },
    });
    const makeNarr = (id: string, text: string) => ({
      id,
      timestampDay: 1,
      timestampTime: '09:00',
      kind: 'narration' as const,
      text,
    });

    const turn1Feed = [
      makeNarr('f_1', 'Rain drums against the guildhall shutters.'),
      makePlayerEntry('f_2', 'I step inside and greet Mira.'),
    ];
    const turn2Feed = [
      ...turn1Feed,
      makeNarr('f_3', 'Mira looks up from her ledger.'),
      makeNpcEntry('f_4', 'Dry off by the brazier first.'),
      makePlayerEntry('f_5', 'Any word from the northern watchtower?'),
    ];
    const turn3Feed = [
      ...turn2Feed,
      makeNpcEntry('f_6', 'Two scouts missed the bell.'),
      makePlayerEntry('f_7', 'Then we ride at dawn.'),
    ];

    const turns = buildConversationTurns({ ...base, feed: turn2Feed });
    expect(turns.map((t) => t.role)).toEqual(['assistant', 'user', 'assistant', 'user']);

    const strictProfile = {
      ...settings.profiles[1],
      provider: 'custom_oai' as const,
      baseUrl: 'https://api.modelgo.ai/v1',
      apiKey: 'mgk_strict',
      model: 'gemini-helium',
      promptPostProcessing: 'strict' as const,
      customOai: {
        ...settings.profiles[1].customOai,
        apiProtocol: 'responses' as const,
        promptCacheKey: false,
      },
    };

    const p1 = buildCacheFirstMessages({
      task: 'main_rp',
      state: { ...base, feed: turn1Feed },
      ruleset: RULESET,
      pack: PACK,
      settings,
      profile: strictProfile,
      userMessage: 'I step inside and greet Mira.',
      targetId: 'all',
    });
    const p2 = buildCacheFirstMessages({
      task: 'main_rp',
      state: { ...base, feed: turn2Feed },
      ruleset: RULESET,
      pack: PACK,
      settings,
      profile: strictProfile,
      userMessage: 'Any word from the northern watchtower?',
      targetId: 'all',
      previousBlocks: p1.blockBreakdown,
    });
    const p3 = buildCacheFirstMessages({
      task: 'main_rp',
      state: { ...base, feed: turn3Feed },
      ruleset: RULESET,
      pack: PACK,
      settings,
      profile: strictProfile,
      userMessage: 'Then we ride at dawn.',
      targetId: 'all',
      previousBlocks: p2.blockBreakdown,
    });

    // Roles strictly alternate: system -> user(opener) -> assistant -> user -> assistant -> user
    expect(p1.messages.map((m) => m.role)).toEqual(['system', 'user', 'assistant', 'user']);
    expect(p2.messages.map((m) => m.role)).toEqual(['system', 'user', 'assistant', 'user', 'assistant', 'user']);
    expect(p3.messages.map((m) => m.role)).toEqual([
      'system',
      'user',
      'assistant',
      'user',
      'assistant',
      'user',
      'assistant',
      'user',
    ]);

    // Closed turns stay byte-for-byte identical across turns!
    expect(p2.messages[0]).toEqual(p1.messages[0]);
    expect(p2.messages[1]).toEqual(p1.messages[1]);
    expect(p2.messages[2]).toEqual(p1.messages[2]);
    // Turn 2's closed user turn is an exact prefix of Turn 1's final user message
    expect(String(p1.messages[3].content).startsWith(String(p2.messages[3].content))).toBe(true);
    // Turn 3 preserves every closed message from Turn 2 (indices 0..4) identically
    for (let i = 0; i <= 4; i++) {
      expect(p3.messages[i]).toEqual(p2.messages[i]);
    }
    expect(String(p3.messages[p3.messages.length - 1].content)).toContain(ALTERNATING_JSON_REMINDER);
    expect(p2.blockBreakdown.some((b) => b.id === 'blk_history_recent')).toBe(false);
    expect(p2.prefixDiffs.find((d) => d.blockId === 'blk_history')?.appended).toBe(true);
    expect(p2.prefixDiffs.find((d) => d.blockId === 'blk_history')?.changed).toBe(false);

    // Verify /v1/responses preserves assistant role items in `input`
    let capturedBody: Record<string, unknown> = {};
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
      capturedBody = JSON.parse(String(init?.body ?? '{}'));
      return new Response(
        JSON.stringify({
          status: 'completed',
          output_text: '{"segments":[{"type":"narration","text":"Dawn approaches."}],"turn_cost":"free"}',
          usage: {
            input_tokens: 8500,
            input_tokens_details: { cached_tokens: 6100 },
            output_tokens: 180,
            total_tokens: 8680,
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }));

    const res = await callLlmChatCompletion({
      profile: strictProfile,
      task: 'main_rp',
      campaignId: 'camp_strict',
      ...p3,
    });
    expect(res.ok).toBe(true);
    const sentInput = capturedBody.input as Array<{ role: string; content: string }>;
    expect(sentInput.map((item) => item.role)).toEqual([
      'user',
      'assistant',
      'user',
      'assistant',
      'user',
      'assistant',
      'user',
    ]);
    expect(res.usage.cachedReadTokens).toBe(6100);
    expect(res.usage.hitRatePct).toBe(72);

    // Explicit cache_control breakpoints stay <= 4 when combined with Strict post-processing
    const orStrict = {
      ...settings.profiles[0],
      model: 'anthropic/claude-sonnet-4',
      promptPostProcessing: 'strict' as const,
      openrouter: { ...settings.profiles[0].openrouter, cachingMode: 'explicit' as const },
    };
    const orBuilt = buildCacheFirstMessages({
      task: 'main_rp',
      state: { ...base, feed: turn3Feed },
      ruleset: RULESET,
      pack: PACK,
      settings,
      profile: orStrict,
      userMessage: 'Then we ride at dawn.',
      targetId: 'all',
    });
    const bpCount = orBuilt.messages.reduce(
      (sum, m) =>
        sum + (Array.isArray(m.content) ? m.content.filter((part) => Boolean(part.cache_control)).length : 0),
      0,
    );
    expect(bpCount).toBeGreaterThan(0);
    expect(bpCount).toBeLessThanOrEqual(4);
  });

  it('supports SSE streaming on OpenAI Responses (ModelGo data-only format), Chat Completions, and Gemini Native', async () => {
    const state = createInitialGameState(RULESET, PACK, { seed: 55 });
    const settings = createDefaultLlmSettings();

    // 1. OpenAI Responses SSE (ModelGo style: data-only lines, no event: header, trailing [DONE])
    const respStreamProfile = {
      ...settings.profiles[1],
      provider: 'custom_oai' as const,
      baseUrl: 'https://api.modelgo.ai/v1',
      apiKey: 'mgk_sse',
      model: 'gemini-helium',
      structuredOutputMode: 'prompt_only_repair' as const,
      customOai: {
        ...settings.profiles[1].customOai,
        apiProtocol: 'responses' as const,
        stream: true,
        promptCacheKey: false,
      },
    };
    const builtResp = buildCacheFirstMessages({
      task: 'main_rp',
      state,
      ruleset: RULESET,
      pack: PACK,
      settings,
      profile: respStreamProfile,
      userMessage: 'Listen at the door.',
      targetId: 'all',
    });

    const responsesSseBody = [
      'data: {"type":"response.created","response":{"id":"resp_1","status":"in_progress"}}',
      '',
      'data: {"type":"response.output_text.delta","delta":"{\\"segments\\":[{\\"type\\":\\"narration\\","}',
      'data: {"type":"response.output_text.delta","delta":"\\"text\\":\\"Footsteps fade.\\"}],\\"turn_cost\\":\\"free\\"}"}',
      'data: {"type":"response.completed","response":{"id":"resp_1","status":"completed","output":[{"type":"message","content":[{"type":"output_text","text":"{\\"segments\\":[{\\"type\\":\\"narration\\",\\"text\\":\\"Footsteps fade.\\"}],\\"turn_cost\\":\\"free\\"}"}]}],"usage":{"input_tokens":8400,"input_tokens_details":{"cached_tokens":5800},"output_tokens":140,"total_tokens":8540}}}',
      'data: [DONE]',
      '',
    ].join('\n');

    let sentRespPayload: Record<string, unknown> = {};
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
      sentRespPayload = JSON.parse(String(init?.body ?? '{}'));
      return new Response(responsesSseBody, {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream', 'x-request-id': 'gw_sse_resp' },
      });
    }));

    const respRes = await callLlmChatCompletion({
      profile: respStreamProfile,
      task: 'main_rp',
      campaignId: 'camp_sse',
      ...builtResp,
    });
    expect(sentRespPayload.stream).toBe(true);
    expect(sentRespPayload.text).toBeUndefined();
    expect(respRes.ok).toBe(true);
    expect(respRes.rawText).toContain('Footsteps fade.');
    expect(respRes.usage.cachedReadTokens).toBe(5800);
    expect(respRes.usage.freshInputTokens).toBe(2600);
    expect(respRes.usage.hitRatePct).toBe(69);
    expect(respRes.inspector.requestId).toBe('gw_sse_resp');

    // Mid-stream error surfaces as ok: false
    const errSse = 'data: {"type":"error","error":{"message":"Upstream stream interrupted"}}\n';
    vi.stubGlobal('fetch', vi.fn(async () =>
      new Response(errSse, { status: 200, headers: { 'Content-Type': 'text/event-stream' } }),
    ));
    const errRes = await callLlmChatCompletion({
      profile: respStreamProfile,
      task: 'main_rp',
      campaignId: 'camp_sse',
      ...builtResp,
    });
    expect(errRes.ok).toBe(false);
    expect(errRes.error).toContain('Upstream stream interrupted');

    // 2. Chat Completions SSE
    const chatSse = [
      'data: {"choices":[{"delta":{"content":"{\\"segments\\":["},"finish_reason":null}]}',
      'data: {"choices":[{"delta":{"content":"{\\"type\\":\\"narration\\",\\"text\\":\\"Clear sky.\\"}],\\"turn_cost\\":\\"free\\"}"},"finish_reason":"stop"}]}',
      'data: {"choices":[],"usage":{"prompt_tokens":5000,"prompt_tokens_details":{"cached_tokens":3500},"completion_tokens":80,"total_tokens":5080}}',
      'data: [DONE]',
    ].join('\n');
    const parsedChat = parseSseResponseBody(chatSse, 'chat_completions');
    expect((parsedChat.choices as Array<{ message: { content: string }; finish_reason: string }>)[0].message.content).toContain('Clear sky.');
    expect((parsedChat.usage as { prompt_tokens_details: { cached_tokens: number } }).prompt_tokens_details.cached_tokens).toBe(3500);

    // 3. Gemini Native SSE routes to :streamGenerateContent?alt=sse and omits `stream` from body
    const gemStreamProfile = {
      ...respStreamProfile,
      customOai: {
        ...respStreamProfile.customOai,
        apiProtocol: 'gemini_native' as const,
        stream: true,
      },
    };
    const gemSse = [
      'data: {"candidates":[{"content":{"role":"model","parts":[{"thought":true,"text":"plan"}]}}]}',
      'data: {"candidates":[{"content":{"role":"model","parts":[{"text":"{\\"segments\\":[{\\"type\\":\\"narration\\",\\"text\\":\\"Wind rises.\\"}],\\"turn_cost\\":\\"free\\"}"}]},"finishReason":"STOP"}],"usageMetadata":{"promptTokenCount":6000,"cachedContentTokenCount":4200,"candidatesTokenCount":90,"thoughtsTokenCount":40,"totalTokenCount":6130}}',
    ].join('\n');

    let gemUrl = '';
    let gemBody: Record<string, unknown> = {};
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      gemUrl = url;
      gemBody = JSON.parse(String(init?.body ?? '{}'));
      return new Response(gemSse, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
    }));
    const gemRes = await callLlmChatCompletion({
      profile: gemStreamProfile,
      task: 'main_rp',
      campaignId: 'camp_sse',
      ...builtResp,
    });
    expect(gemUrl).toBe('https://api.modelgo.ai/v1beta/models/gemini-helium:streamGenerateContent?alt=sse');
    expect(gemBody.stream).toBeUndefined();
    expect(gemRes.ok).toBe(true);
    expect(gemRes.rawText).toContain('Wind rises.');
    expect(gemRes.usage.cachedReadTokens).toBe(4200);

    // 4. Settings migration sanitizes promptPostProcessing and customOai.stream
    const migrated = migrateLlmSettings({
      profiles: [
        { ...settings.profiles[1], promptPostProcessing: 'strict', customOai: { ...settings.profiles[1].customOai, stream: true } },
        { ...settings.profiles[0], promptPostProcessing: 'invalid_mode' as never },
      ],
    });
    expect(migrated.profiles[0].promptPostProcessing).toBe('strict');
    expect(migrated.profiles[0].customOai.stream).toBe(true);
    expect(migrated.profiles[1].promptPostProcessing).toBe('none');
    expect(migrated.profiles[1].customOai.stream).toBe(false);
  });
});
