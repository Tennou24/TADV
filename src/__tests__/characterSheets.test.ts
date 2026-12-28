import { describe, expect, it } from 'vitest';
import { createDefaultLlmSettings, resolveProfileForTask } from '../data/llmDefaults';
import rawRuleset from '../data/mmorpg-ruleset.json';
import rawWorldPack from '../data/mmorpg-world-pack.json';
import { createCustomWorldState, createEmptyWorldDraft, resolveWorldPackForState } from '../data/sandboxWorld';
import {
  buildCacheFirstMessages,
  buildCharacterStaticXml,
  buildPortraitPromptFromCharacter,
  buildProtagonistAssistPrompt,
  dispatchGameAction,
  mergeWorldPatchIntoDraft,
  parseProtagonistAssistJson,
  parseWorldBuilderJson,
} from '../engine';
import { WorldPack, WorldPackSchema } from '../types/game';
import { Ruleset, RulesetSchema } from '../types/ruleset';

const RULESET: Ruleset = RulesetSchema.parse(rawRuleset);
const PACK: WorldPack = WorldPackSchema.parse(rawWorldPack) as WorldPack;

describe('Phase 5: Structured Character Sheets & Neutral Prompt Injection', () => {
  it('persists structured CharacterAppearance (with conditional BWH for female) through WorldBuilder -> createCustomWorldState -> XML without duplicate blurb/background', () => {
    const rawWorld = JSON.stringify({
      worldName: 'Veridian Reach',
      genre: 'Fantasy',
      tone: 'Grounded',
      worldBible: 'Borderlands policed by lantern wardens.',
      startingLocationName: 'East Gate',
      people: [
        {
          name: 'Mira Vale',
          kind: 'companion',
          role: 'Healer',
          blurb: 'Sun-chapel medic; practical, calm under pressure.',
          profile: {
            gender: 'Female',
            age: '22',
            height: '163 cm',
            weight: '51 kg',
            hairStyle: 'Long braided',
            hairColor: 'Chestnut',
            eyeColor: 'Hazel',
            bwh: '84-57-85 cm',
            build: 'Slender',
            notableFeatures: 'freckles across nose',
            outfit: 'white linen tunic, brass pendant',
          },
          voice: 'Warm and concise.',
          never: 'Never abandons injured allies.',
          samples: ['Hold still.'],
        },
        {
          name: 'Bram Holt',
          kind: 'npc',
          role: 'NPC',
          blurb: 'Gate sergeant who checks manifests.',
          profile: {
            gender: 'Male',
            age: '38',
            height: '182 cm',
            weight: '86 kg',
            hairStyle: 'Short cropped',
            hairColor: 'Iron gray',
            eyeColor: 'Brown',
            bwh: '99-88-99 cm', // must be stripped for male characters
            outfit: 'leather brigandine, lantern belt',
          },
        },
      ],
    });

    const parsed = parseWorldBuilderJson(rawWorld);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const draft = createEmptyWorldDraft();
    const merged = mergeWorldPatchIntoDraft(draft, parsed.patch, 'overwrite_present').draft;
    merged.protagonist.name = 'Rowan';
    merged.protagonist.background = 'Trained at the eastern border garrison before retiring.';
    merged.protagonist.profile = {
      gender: 'Male',
      age: '27',
      height: '178 cm',
      weight: '74 kg',
      hairColor: 'Dark brown',
      hairStyle: 'Short wavy',
      eyeColor: 'Amber',
      outfit: 'wool cloak, iron gauntlets',
    };

    // Female keeps bwh; Male strips bwh
    expect(merged.people[0].profile?.bwh).toBe('84-57-85 cm');
    expect(merged.people[1].profile?.bwh).toBeUndefined();

    // Protagonist assist prompt enforces neutral direct style
    const assistPrompt = buildProtagonistAssistPrompt(merged, 'calm scout');
    expect(assistPrompt).toContain('neutral, objective, direct fact-sheet style');
    const assistParsed = parseProtagonistAssistJson(
      JSON.stringify({
        name: 'Lyra',
        profile: { gender: 'Female', age: '23', height: '165 cm', bwh: '86-58-86 cm', eyeColor: 'Emerald green' },
      }),
    );
    expect(assistParsed.ok).toBe(true);
    if (assistParsed.ok) expect(assistParsed.data.profile?.bwh).toBe('86-58-86 cm');

    const state = createCustomWorldState(merged, RULESET, { campaignId: 'camp_char_test', seed: 7 });
    const mira = Object.values(state.entities).find((e) => e.name === 'Mira Vale')!;
    const protag = state.entities.pc_protagonist;

    const xml = buildCharacterStaticXml([mira, protag], createDefaultLlmSettings().npcSheetSchema);
    expect(xml).toContain('bwh="84-57-85 cm"');
    expect(xml).toContain('hair="Long braided, Chestnut"');
    expect(xml).toContain('<features>freckles across nose</features>');
    expect(xml).toContain('<outfit>white linen tunic, brass pendant</outfit>');
    // No duplicate blurb when blurb is a prefix of background
    expect(xml).not.toContain(`<summary>${protag.blurb}</summary>`);
    expect(xml).toContain(`<background>${protag.background}</background>`);

    // SET_ENTITY_PROFILE updates fields live without resetting campaign
    const edited = dispatchGameAction(
      state,
      { type: 'SET_ENTITY_PROFILE', entityId: mira.id, patch: { eyeColor: 'Green', age: '23' } },
      RULESET,
      resolveWorldPackForState(state, PACK),
    );
    expect(edited.entities[mira.id].profile?.eyeColor).toBe('Green');
    expect(edited.entities[mira.id].age).toBe('23');
  });

  it('injects <room_npcs> with ambient appearance in volatile tail while leaving BP2 cache untouched across room changes', () => {
    const draft = createEmptyWorldDraft();
    draft.worldName = 'Harbor';
    draft.protagonist.name = 'Tarin';
    draft.startingLocationName = 'Pier 1';
    draft.people = [
      {
        id: 'p1',
        name: 'Sera',
        kind: 'npc',
        role: 'NPC',
        blurb: 'Harbor clerk keeping shipping ledgers.',
        profile: { gender: 'Female', age: '29', height: '166 cm', hairColor: 'Black', hairStyle: 'Bun', eyeColor: 'Gray', outfit: 'navy coat' },
        voice: '',
        never: '',
        samples: '',
      },
    ];
    let state = createCustomWorldState(draft, RULESET, { campaignId: 'camp_room_npc', seed: 12 });
    const pack = resolveWorldPackForState(state, PACK);
    const settings = createDefaultLlmSettings();
    const orProfile = resolveProfileForTask(settings, 'main_rp');

    const msg1 = buildCacheFirstMessages({
      task: 'main_rp',
      state,
      ruleset: RULESET,
      pack,
      settings,
      profile: orProfile,
      userMessage: 'Greet Sera.',
      targetId: 'all',
    });
    const tailText1 = JSON.stringify(msg1.messages[msg1.messages.length - 1]);
    expect(tailText1).toContain('<room_npcs>');
    expect(tailText1).toContain('navy coat');
    expect(tailText1).toContain('Bun, Black');

    // Add second room and move there -> BP1 and BP2 hashes stay identical!
    state = {
      ...state,
      dynamicNodes: [
        ...state.dynamicNodes,
        {
          id: 'node_warehouse',
          name: 'Salt Warehouse',
          region: 'Harbor',
          description: 'Timber shed smelling of brine.',
          safeZone: true,
          nodeType: 'field',
          exits: [{ toNodeId: 'node_origin', label: 'Pier 1', travelMinutes: 5 }],
          ambientNpcs: [],
          encounterTable: [],
        },
      ],
      currentNodeId: 'node_warehouse',
    };
    const msg2 = buildCacheFirstMessages({
      task: 'main_rp',
      state,
      ruleset: RULESET,
      pack,
      settings,
      profile: orProfile,
      userMessage: 'Inspect crates.',
      targetId: 'all',
      previousBlocks: msg1.blockBreakdown,
    });
    expect(msg2.prefixDiffs[0].changed).toBe(false);
    expect(msg2.prefixDiffs[1].changed).toBe(false);
    expect(msg2.prefixDiffs[msg2.prefixDiffs.length - 1].changed).toBe(true);
  });

  it('formats structured profile fields cleanly in buildPortraitPromptFromCharacter', () => {
    const prompt = buildPortraitPromptFromCharacter({
      name: 'Mira',
      race: 'Human',
      className: 'Acolyte',
      genre: 'Fantasy',
      profile: {
        gender: 'Female',
        age: '22',
        build: 'Slender',
        hairColor: 'Chestnut',
        hairStyle: 'Long braided',
        eyeColor: 'Hazel',
        notableFeatures: 'freckles',
        outfit: 'white linen tunic',
      },
    });
    expect(prompt).toContain('Female');
    expect(prompt).toContain('age 22');
    expect(prompt).toContain('Slender');
    expect(prompt).toContain('Chestnut Long braided hair');
    expect(prompt).toContain('Hazel eyes');
    expect(prompt).toContain('freckles');
    expect(prompt).toContain('white linen tunic');
  });
});
