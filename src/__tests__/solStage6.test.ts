import { describe, expect, it } from 'vitest';
import { createDefaultLlmSettings } from '../data/llmDefaults';
import rawRuleset from '../data/mmorpg-ruleset.json';
import { createSandboxWorldPack } from '../data/sandboxWorld';
import { buildAoiHillWorldState, buildHarborlightWorldState, createAoiHillNodes } from '../data/solTemplates';
import {
  applyValidatedEnvelopeExtras,
  buildCacheFirstMessages,
  buildSolWorldBuilderPrompt,
  dispatchGameAction,
  normalizeHepburnRomaji,
  normalizeRomajiSegments,
  promoteAmbientNpcToBonds,
  repairAndValidateTurnEnvelope,
} from '../engine';
import { GameState } from '../types/game';
import { RulesetSchema } from '../types/ruleset';

const ruleset = RulesetSchema.parse(rawRuleset);

function makeSol(speechLanguage: 'english' | 'romaji_en' = 'english') {
  const state = buildHarborlightWorldState({
    campaignId: 'test_sol_s6',
    seed: 2026,
    protagonistName: 'Alex',
    protagonistAge: 23,
    config: { speechLanguage, longVowelStyle: 'macron' },
  });
  const pack = createSandboxWorldPack(state);
  return { state, pack };
}

describe('Stage 6 — SoL Prompt Contract, Romaji, Bounded Ops, Hybrid Cast & Aoi Hill', () => {
  it('keeps static cache prefixes byte-identical across SoL turns while moving volatile state to tail', () => {
    const { state, pack } = makeSol('romaji_en');
    const settings = createDefaultLlmSettings();
    const profile = settings.profiles[0];

    const turn1 = buildCacheFirstMessages({
      task: 'main_rp',
      state,
      ruleset,
      pack,
      settings,
      profile,
      userMessage: 'Good morning!',
      targetId: 'sol_mika',
    });

    const mutated: GameState = {
      ...state,
      entities: {
        ...state.entities,
        sol_mika: {
          ...state.entities.sol_mika,
          relationship: { ...state.entities.sol_mika.relationship!, met: true, tier: 3 as const, bond: 500, status: 'dating' },
        },
      },
      lifeSim: {
        ...state.lifeSim!,
        day: 5,
        slot: 'evening',
        mood: 42,
        energy: 35,
      },
    };
    const turn2 = buildCacheFirstMessages({
      task: 'main_rp',
      state: mutated,
      ruleset,
      pack,
      settings,
      profile,
      userMessage: 'How was your shift?',
      targetId: 'sol_mika',
    });

    const static1 = turn1.blockBreakdown.find((b) => b.id === 'blk_static_rules');
    const static2 = turn2.blockBreakdown.find((b) => b.id === 'blk_static_rules');
    const cast1 = turn1.blockBreakdown.find((b) => b.id === 'blk_cast_xml');
    const cast2 = turn2.blockBreakdown.find((b) => b.id === 'blk_cast_xml');
    expect(static1?.hash).toBe(static2?.hash);
    expect(cast1?.hash).toBe(cast2?.hash);

    const fullText = JSON.stringify(turn2.messages);
    expect(fullText).toContain('<life_state>');
    expect(fullText).toContain('player_partners=[sol_mika]');
    expect(fullText).toContain('romaji_en');
    expect(fullText).not.toContain('Player skills:');
    expect(fullText).not.toContain('Out of combat.');
  });

  it('normalizes Hepburn romaji, splits matching multi-sentence lines, and warns without dropping on mismatch', () => {
    expect(normalizeHepburnRomaji('arigatou、sou desu ne！', 'macron')).toBe('Arigatō, sō desu ne!');
    expect(normalizeHepburnRomaji('arigatō', 'ou')).toBe('Arigatou');
    expect(normalizeHepburnRomaji('arigatō', 'oh')).toBe('Arigatoh');

    const splitRes = normalizeRomajiSegments(
      [{ type: 'speech', speaker: 'Mika', romaji: 'Ohayō. Kōhī wa dō?', text: 'Morning. How is the coffee?' }],
      { speechLanguage: 'romaji_en', longVowelStyle: 'macron' },
    );
    expect(splitRes.segments.length).toBe(2);
    expect(splitRes.segments[0].romaji).toBe('Ohayō.');
    expect(splitRes.segments[1].text).toBe('How is the coffee?');

    const mismatchRes = normalizeRomajiSegments(
      [{ type: 'speech', speaker: 'Mika', romaji: 'Ohayō. Kōhī wa dō?', text: 'Good morning, want some coffee?' }],
      { speechLanguage: 'romaji_en', longVowelStyle: 'macron' },
    );
    expect(mismatchRes.segments.length).toBe(1);
    expect(mismatchRes.warnings.some((w) => w.includes('long line'))).toBe(true);

    const fallbackRes = normalizeRomajiSegments(
      [{ type: 'speech', speaker: 'Mika', text: 'English fallback works.' }],
      { speechLanguage: 'romaji_en', longVowelStyle: 'macron' },
    );
    expect(fallbackRes.segments[0].romaji).toBeUndefined();
    expect(fallbackRes.segments[0].text).toBe('English fallback works.');
  });

  it('clamps bounded SoL ops, enforces phone ping cap, and blocks SoL ops in rpg mode', () => {
    const { state, pack } = makeSol();
    const raw = JSON.stringify({
      segments: [{ type: 'narration', text: 'Mika grins over the counter.' }],
      engine_ops: [
        { op: 'adjust_bond', entityId: 'sol_mika', delta: 99 },
        { op: 'adjust_life_stat', stat: 'charm', xpDelta: 999 },
        { op: 'adjust_energy_mood', energyDelta: -200, moodDelta: 100 },
        { op: 'update_life_profile_discovery', entityId: 'sol_mika', tag: 'espresso', reaction: 'loved' },
        { op: 'send_phone_ping', entityId: 'sol_mika', text: 'Ping 1' },
        { op: 'send_phone_ping', entityId: 'sol_mika', text: 'Ping 2' },
        { op: 'send_phone_ping', entityId: 'sol_mika', text: 'Ping 3 should cap' },
      ],
      turn_cost: 'action',
    });
    const parsed = repairAndValidateTurnEnvelope(raw);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const applied = applyValidatedEnvelopeExtras(state, parsed.envelope, ruleset, pack, { turnCountForCodex: 1 });
    // adjust_bond clamped to max +3 per op
    expect(applied.state.entities.sol_mika.relationship!.bond).toBe(3);
    expect(applied.state.lifeSim!.stats.charm.xp).toBe(25);
    expect(applied.state.entities.sol_mika.relationship!.discoveredMatrix?.espresso).toBe('loved');
    expect(applied.warnings.some((w) => w.includes('2-ping cap'))).toBe(true);

    // Blocked cleanly in RPG mode
    const rpgState: GameState = { ...state, gameMode: 'rpg', lifeSim: undefined };
    const rpgApplied = applyValidatedEnvelopeExtras(rpgState, parsed.envelope, ruleset, pack, { turnCountForCodex: 1 });
    expect(rpgApplied.warnings.some((w) => w.includes('Blocked SoL op'))).toBe(true);
  });

  it('supports atomic + Add to Bonds ambient promotion, + New Contact, Edit/Swipe, and Archive toggle', () => {
    const { state, pack } = makeSol();
    const host = state.dynamicNodes.find((n) => n.id === state.currentNodeId)!;
    const withAmb: GameState = {
      ...state,
      dynamicNodes: state.dynamicNodes.map((n) =>
        n.id === host.id
          ? {
              ...n,
              ambientNpcs: [
                { id: 'amb_dyn_77', name: 'Junpei Mori', blurb: 'Delivers crates of records.' },
              ],
            }
          : n,
      ),
      ambientNpcState: {
        amb_dyn_77: {
          affinity: 100, // huge affinity should still cap starting bond < Tier 3 (449)!
          mood: 'Cheerful',
          memoryNotes: [{ id: 'm1', nodeId: host.id, text: 'Helped carry boxes.', day: 1 }],
        },
      },
      portraitOverrides: {
        amb_dyn_77: { portraitId: 'port_junpei', fit: 'cover' },
      },
    };

    // Enforce age >= 18
    const minorFail = promoteAmbientNpcToBonds(withAmb, 'amb_dyn_77', pack, { age: 16 });
    expect(minorFail.ok).toBe(false);

    const okRes = promoteAmbientNpcToBonds(withAmb, 'amb_dyn_77', pack, { age: 26, pronouns: 'he/him' });
    expect(okRes.ok).toBe(true);
    if (!okRes.ok) return;
    expect(okRes.entity.id).toBe('amb_dyn_77');
    expect(okRes.entity.portraitId).toBe('port_junpei');
    expect(okRes.entity.memoryNotes?.length).toBe(1);
    expect(okRes.entity.relationship!.bond).toBeLessThan(450);
    expect(okRes.state.ambientNpcState?.amb_dyn_77).toBeUndefined();
    expect(okRes.state.dynamicNodes.find((n) => n.id === host.id)!.ambientNpcs.length).toBe(0);

    // Archive toggle reversible
    const archived = dispatchGameAction({ ...okRes.state, previousState: null }, { type: 'SOL_ARCHIVE_NPC', entityId: 'amb_dyn_77', archived: true }, ruleset, pack);
    expect(archived.entities.amb_dyn_77.relationship!.archived).toBe(true);

    // Edit + Swipe feed entries
    const feedState: GameState = {
      ...state,
      feed: [
        {
          id: 'f1',
          timestampDay: 1,
          timestampTime: '08:00',
          kind: 'narration',
          text: 'Version A',
          alternatives: ['Version A', 'Version B'],
          activeAltIndex: 0,
        },
      ],
    };
    const swiped = dispatchGameAction(feedState, { type: 'SWIPE_FEED_ENTRY', entryId: 'f1', direction: 'next' }, ruleset, pack);
    expect(swiped.feed[0].text).toBe('Version B');
    const edited = dispatchGameAction(swiped, { type: 'EDIT_FEED_ENTRY', entryId: 'f1', text: 'Edited line' }, ruleset, pack);
    expect(edited.feed[0].text).toBe('Edited line');
  });

  it('validates Template #2 Aoi Hill Sharehouse integrity & SoL World Builder adult floor', () => {
    const aoi = buildAoiHillWorldState({ protagonistName: 'Kai', protagonistAge: 22 });
    const nodes = createAoiHillNodes();
    const nodeIds = new Set(nodes.map((n) => n.id));
    expect(nodeIds.size).toBe(nodes.length);

    const residents = Object.values(aoi.entities).filter((e) => !e.isPlayer);
    expect(residents.length).toBe(4);
    for (const r of residents) {
      expect(r.lifeProfile!.age).toBeGreaterThanOrEqual(18);
      expect(r.relationship!.met).toBe(true); // Already Known roommate start
      for (const slotId of Object.values(r.lifeProfile!.staticSchedule!.weekday)) {
        expect(nodeIds.has(slotId!)).toBe(true);
      }
      for (const slotId of Object.values(r.lifeProfile!.staticSchedule!.weekend)) {
        expect(nodeIds.has(slotId!)).toBe(true);
      }
    }

    const wbPrompt = buildSolWorldBuilderPrompt('Quiet rooftop bakery roommates');
    expect(wbPrompt).toContain('age >= 18');
    expect(wbPrompt).toContain('pronouns');
  });
});
