import { describe, expect, it } from 'vitest';
import rawRuleset from '../data/mmorpg-ruleset.json';
import rawWorldPack from '../data/mmorpg-world-pack.json';
import {
  createInitialGameState,
  dispatchGameAction,
  estimateContextTokens,
  matchRelevantCodex,
  migrateGameState,
  normalizeKeywords,
} from '../engine';
import { resolvePortraitRef } from '../store/assets';
import { GameState, WorldPack, WorldPackSchema } from '../types/game';
import { Ruleset, RulesetSchema } from '../types/ruleset';

const RULESET: Ruleset = RulesetSchema.parse(rawRuleset);
const PACK: WorldPack = WorldPackSchema.parse(rawWorldPack) as WorldPack;

describe('Milestone 2: Codex, Portraits, UI Prefs, Migration', () => {
  it('supports Codex CRUD and deterministic keyword/entity matching', () => {
    let state = createInitialGameState(RULESET, PACK, { seed: 42 });
    const startCount = state.codex.length;

    expect(normalizeKeywords('Crypt, crypt,  lantern , ')).toEqual(['Crypt', 'lantern']);

    state = dispatchGameAction(
      state,
      {
        type: 'ADD_CODEX_ENTRY',
        entry: {
          title: 'Secret Crypt Key',
          category: 'item',
          summary: 'Hidden behind the loose moss tile.',
          keywords: ['crypt', 'loose tile'],
          linkedEntityIds: ['amb_toma'],
          visibility: 'player',
          pinned: false,
        },
      },
      RULESET,
      PACK,
    );

    expect(state.codex.length).toBe(startCount + 1);
    const created = state.codex[0];
    expect(created.title).toBe('Secret Crypt Key');

    const gmState = dispatchGameAction(
      state,
      {
        type: 'ADD_CODEX_ENTRY',
        entry: {
          title: 'GM Twist',
          category: 'rumor',
          summary: 'Toma knows the crypt architect.',
          keywords: ['crypt'],
          linkedEntityIds: [],
          visibility: 'hidden_gm',
          pinned: false,
        },
      },
      RULESET,
      PACK,
    );

    const matchedPlayer = matchRelevantCodex(gmState.codex, {
      activeEntityIds: [],
      recentText: 'We search near the CRYPT archway.',
    });
    expect(matchedPlayer.pinned.some((c) => c.id === 'codex_seed_oakhaven')).toBe(true);
    expect(matchedPlayer.relevant.map((c) => c.title)).toContain('Secret Crypt Key');
    expect(matchedPlayer.relevant.map((c) => c.title)).not.toContain('GM Twist');

    const matchedByEntity = matchRelevantCodex(gmState.codex, {
      activeEntityIds: ['amb_toma'],
      recentText: 'Nothing special here.',
      includeHiddenGm: true,
    });
    expect(matchedByEntity.relevant.map((c) => c.title)).toContain('Secret Crypt Key');

    const updated = dispatchGameAction(
      gmState,
      { type: 'UPDATE_CODEX_ENTRY', id: created.id, patch: { pinned: true } },
      RULESET,
      PACK,
    );
    expect(updated.codex.find((c) => c.id === created.id)?.pinned).toBe(true);

    const deleted = dispatchGameAction(
      updated,
      { type: 'DELETE_CODEX_ENTRY', id: created.id },
      RULESET,
      PACK,
    );
    expect(deleted.codex.some((c) => c.id === created.id)).toBe(false);
  });

  it('estimates context tokens and reflects new feed messages & codex entries', () => {
    const base = createInitialGameState(RULESET, PACK, { seed: 7 });
    const stats0 = estimateContextTokens(base, PACK);
    expect(stats0.total).toBeGreaterThan(0);
    expect(stats0.pct).toBeGreaterThan(0);

    const after = dispatchGameAction(
      base,
      {
        type: 'SEND_FREEFORM_MESSAGE',
        text: 'We should check the mossy archway and bring spare lanterns before nightfall.',
        targetId: 'party',
      },
      RULESET,
      PACK,
    );
    expect(after.turnCount).toBe(base.turnCount);
    expect(after.feed[after.feed.length - 1].speaker?.name).toBe('Rowan');
    expect(after.feed[after.feed.length - 1].pills).toContain('Party');

    const stats1 = estimateContextTokens(after, PACK);
    expect(stats1.historyTokens).toBeGreaterThan(stats0.historyTokens);
  });

  it('propagates portrait overrides to party, monsters (live + future spawns), and resolves instance IDs', () => {
    let state = createInitialGameState(RULESET, PACK, { seed: 101 });

    // Set monster override before encounter
    state = dispatchGameAction(
      state,
      {
        type: 'SET_PORTRAIT',
        targetKind: 'mob',
        targetId: 'mob_moss_slime',
        portraitId: 'por_slime_1',
        fit: 'contain',
      },
      RULESET,
      PACK,
    );
    expect(state.portraitOverrides.mob_moss_slime).toEqual({
      portraitId: 'por_slime_1',
      fit: 'contain',
    });

    // Resolve spawned instance ID fallback
    expect(resolvePortraitRef({ id: 'mob_moss_slime#2' }, state.portraitOverrides)).toEqual({
      portraitId: 'por_slime_1',
      fit: 'contain',
    });

    // Travel to Sunlit Meadows and start a forced Slime encounter
    state = dispatchGameAction(state, { type: 'TRAVEL', toNodeId: 'node_field' }, RULESET, PACK);
    state = dispatchGameAction(
      state,
      { type: 'START_ENCOUNTER', mobIds: ['mob_moss_slime', 'mob_moss_slime'] },
      RULESET,
      PACK,
    );
    const slimes = Object.values(state.combat?.enemies ?? {});
    expect(slimes.length).toBe(2);
    expect(slimes[0].portraitId).toBe('por_slime_1');
    expect(slimes[1].portraitFit).toBe('contain');

    // Clearing removes from live enemy instances and overrides
    state = dispatchGameAction(
      state,
      { type: 'SET_PORTRAIT', targetKind: 'mob', targetId: 'mob_moss_slime' },
      RULESET,
      PACK,
    );
    expect(state.portraitOverrides.mob_moss_slime).toBeUndefined();
    expect(Object.values(state.combat?.enemies ?? {})[0].portraitId).toBeUndefined();
  });

  it('persists UI preference toggles and safely migrates Milestone 1 saves', () => {
    let state = createInitialGameState(RULESET, PACK, { seed: 55 });
    state = dispatchGameAction(
      state,
      { type: 'SET_UI_PREFS', patch: { speechStyle: 'avatar_bubble', battleViewMode: 'feed' } },
      RULESET,
      PACK,
    );
    expect(state.uiPrefs).toEqual({ speechStyle: 'avatar_bubble', battleViewMode: 'feed' });

    // Simulate an older Milestone 1 save missing M2 properties
    const legacyRaw = {
      ...state,
      codex: undefined,
      portraitOverrides: undefined,
      uiPrefs: undefined,
      previousState: null,
    } as unknown as Partial<GameState> & Pick<GameState, 'campaignId' | 'rulesetId' | 'version'>;

    const migrated = migrateGameState(legacyRaw);
    expect(migrated.codex).toEqual([]);
    expect(migrated.portraitOverrides).toEqual({});
    expect(migrated.uiPrefs).toEqual({ speechStyle: 'inline_tag', battleViewMode: 'stage' });
    expect(migrated.currencies.gold).toBe(state.currencies.gold);
  });
});
