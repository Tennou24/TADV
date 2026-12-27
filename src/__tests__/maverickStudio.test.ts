import { describe, expect, it } from 'vitest';
import { createDefaultLlmSettings, DEFAULT_NOVELAI_SETTINGS } from '../data/llmDefaults';
import rawRuleset from '../data/mmorpg-ruleset.json';
import rawWorldPack from '../data/mmorpg-world-pack.json';
import {
  createCustomWorldState,
  createEmptyWorldDraft,
  resolveRulesetForState,
  resolveWorldPackForState,
  SANDBOX_WORLD_PACK_ID,
  WORLD_MECHANIC_PRESETS,
} from '../data/sandboxWorld';
import {
  buildBackgroundPromptFromScene,
  buildCacheFirstMessages,
  buildNovelAiRequestPayload,
  buildPortraitPromptFromCharacter,
  dispatchGameAction,
  findWorldNode,
  mergeWorldPatchIntoDraft,
  parseProtagonistAssistJson,
  parseWorldBuilderJson,
} from '../engine';
import { WorldPack, WorldPackSchema } from '../types/game';
import { Ruleset, RulesetSchema } from '../types/ruleset';

const BASE_RULESET: Ruleset = RulesetSchema.parse(rawRuleset);
const LEGACY_PACK: WorldPack = WorldPackSchema.parse(rawWorldPack) as WorldPack;

describe('Maverick World Studio & Empty Sandbox', () => {
  it('creates a genre-agnostic sandbox world with zero Oakhaven leakage', () => {
    const draft = createEmptyWorldDraft();
    const scifi = WORLD_MECHANIC_PRESETS.find((p) => p.id === 'scifi_cyber')!;
    draft.worldName = 'Neo-Manila 2099';
    draft.genre = 'Cyberpunk Noir';
    draft.tone = 'Neon, rainy, tense';
    draft.worldBible = 'Mega-towers rise over flooded metro canals ruled by courier syndicates.';
    draft.startingLocationName = 'Intramuros Sky-Dock';
    draft.startingRegion = 'Sector 4';
    draft.startingLocationDesc = 'Rain hisses on neon landing pads above the bay.';
    draft.mechanics = {
      presetId: scifi.id,
      currencyName: scifi.currencyName,
      currencyShortLabel: scifi.currencyShortLabel,
      startingCurrency: 120,
      hpLabel: scifi.poolLabels.hp,
      mpLabel: scifi.poolLabels.mp,
      attributeLabels: structuredClone(scifi.attributeLabels),
    };
    draft.races = [
      { id: 'r1', name: 'Chrome-Born', description: 'Augmented from birth.', statBonuses: { int: 2, dex: 1 } },
    ];
    draft.classes = [
      { id: 'c1', name: 'Netrunner', role: 'DPS', description: 'Ghost in the grid.', statBonuses: { int: 1 } },
    ];
    draft.loreEntries = [
      { id: 'l1', title: 'Typhoon Wall', category: 'location', summary: 'Sea wall protecting Upper Manila.', keywords: 'wall, sea', pinned: true },
    ];
    draft.people = [
      { id: 'p1', name: 'Tala', kind: 'companion', role: 'Support', blurb: 'Drone mechanic', voice: 'Fast, upbeat', never: 'Never stiff', samples: 'Keep moving!' },
      { id: 'p2', name: 'Broker Jun', kind: 'npc', role: 'Merchant', blurb: 'Fixer at dock 9', voice: '', never: '', samples: 'Got creds?' },
    ];
    draft.protagonist.name = 'Kael';
    draft.protagonist.age = '26';
    draft.protagonist.pronouns = 'he/him';
    draft.protagonist.race = 'Chrome-Born';
    draft.protagonist.className = 'Netrunner';
    draft.protagonist.appearance = 'Silver cybernetic left eye, damp trench coat.';
    draft.protagonist.background = 'Ex-syndicate courier hiding from Orbital Security.';

    const state = createCustomWorldState(draft, BASE_RULESET, { campaignId: 'world_cyber_1', seed: 42 });
    const resolvedPack = resolveWorldPackForState(state, LEGACY_PACK);
    const resolvedRuleset = resolveRulesetForState(state, BASE_RULESET);

    expect(state.worldPackId).toBe(SANDBOX_WORLD_PACK_ID);
    expect(state.gameMode).toBe('rpg');
    expect(state.playMode).toBe('narrative');
    expect(resolvedPack.id).toBe(SANDBOX_WORLD_PACK_ID);
    expect(resolvedPack.nodes.length).toBe(0);

    const startNode = findWorldNode(resolvedPack, state, state.currentNodeId);
    expect(startNode?.name).toBe('Intramuros Sky-Dock');
    expect(startNode?.ambientNpcs.map((n) => n.name)).toEqual(['Broker Jun']);

    // Protagonist stats include race (+2 INT, +1 DEX) + class (+1 INT)
    const protag = state.entities.pc_protagonist;
    expect(protag.name).toBe('Kael');
    expect(protag.baseAttributes.int).toBe(13);
    expect(protag.baseAttributes.dex).toBe(11);
    expect(protag.race).toBe('Chrome-Born');
    expect(protag.className).toBe('Netrunner');
    expect(state.partyIds).toContain('npc_start_1');
    expect(state.currencies.gold).toBe(120);

    // Ruleset overrides apply labels safely without breaking math
    expect(resolvedRuleset.currencies[0].label).toBe('Credits');
    expect(resolvedRuleset.attributes.find((a) => a.key === 'int')?.label).toBe('Tech');
    expect(resolvedRuleset.resourcePools.find((p) => p.key === 'mp')?.label).toBe('Energy');

    // No Oakhaven references in initial feed or prompt
    const settings = createDefaultLlmSettings();
    const prompt = buildCacheFirstMessages({
      task: 'main_rp',
      state,
      ruleset: resolvedRuleset,
      pack: resolvedPack,
      settings,
      profile: settings.profiles[0],
      userMessage: 'I scan the landing bay.',
      targetId: 'all',
    });
    const fullPromptText = prompt.messages
      .map((m) => (typeof m.content === 'string' ? m.content : m.content.map((p) => p.text).join('\n')))
      .join('\n');

    expect(fullPromptText).toContain('Neo-Manila 2099');
    expect(fullPromptText).toContain('<race>Chrome-Born</race>');
    expect(fullPromptText).toContain('<class>Netrunner</class>');
    expect(fullPromptText).toContain('120cr');
    expect(fullPromptText.toLowerCase()).not.toContain('oakhaven');

    // Scene background override & defeat recovery stay sandbox-aware
    const withBg = dispatchGameAction(
      state,
      { type: 'SET_NODE_BACKGROUND', nodeId: startNode!.id, backgroundId: 'bg_test_1' },
      resolvedRuleset,
      resolvedPack,
    );
    expect(withBg.nodeBackgroundOverrides?.[startNode!.id]).toBe('bg_test_1');

    const recovered = dispatchGameAction(withBg, { type: 'RESET_DEFEAT_TO_TOWN' }, resolvedRuleset, resolvedPack);
    const lastLine = recovered.feed.at(-1)?.text ?? '';
    expect(lastLine).toContain('Intramuros Sky-Dock');
    expect(lastLine.toLowerCase()).not.toContain('oakhaven');
  });

  it('parses messy AI World Builder JSON and merges non-destructively in fill_empty mode', () => {
    const raw = `\`\`\`json
    {
      "worldName": "Shattered Archipelago",
      "genre": "Solarpunk Fantasy",
      "worldBible": "Floating wind-islands linked by glider routes.",
      "startingLocationName": "Aerie Pier",
      "loreEntries": [{ "title": "Wind Guild", "category": "faction", "summary": "Controls sky-lanes.", "keywords": ["guild", "glider"], "pinned": true }],
      "races": [{ "name": "Skykin", "description": "Wind-adapted islanders.", "statBonuses": { "dex": 2 } }],
      "classes": [{ "name": "Glider Scout", "role": "DPS", "description": "Fast aerial skirmisher." }],
      "mechanics": { "currencyName": "Aether Marks", "currencyShortLabel": "am", "hpLabel": "Vitality", "mpLabel": "Wind" },
    }
    \`\`\``;

    const parsed = parseWorldBuilderJson(raw);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const draft = createEmptyWorldDraft();
    draft.worldName = 'My Custom Name';
    const merged = mergeWorldPatchIntoDraft(draft, parsed.patch, 'fill_empty');

    // Preserves existing worldName in fill_empty mode while filling empty sections
    expect(merged.draft.worldName).toBe('My Custom Name');
    expect(merged.draft.genre).toBe('Solarpunk Fantasy');
    expect(merged.draft.races[0].name).toBe('Skykin');
    expect(merged.draft.classes[0].name).toBe('Glider Scout');
    expect(merged.draft.loreEntries[0].pinned).toBe(true);
    expect(merged.draft.mechanics.currencyName).toBe('Aether Marks');

    const protagParsed = parseProtagonistAssistJson(
      '{"name":"Vex","age":"22","appearance":"Wind-swept hair, brass goggles.","background":"Former courier."}',
    );
    expect(protagParsed.ok).toBe(true);
  });

  it('builds valid NovelAI V4.5 & V3 payloads and prompt helpers', () => {
    const portraitPrompt = buildPortraitPromptFromCharacter({
      name: 'Kael',
      race: 'Chrome-Born',
      className: 'Netrunner',
      appearance: 'Silver cybernetic eye',
      genre: 'Cyberpunk',
    });
    expect(portraitPrompt).toContain('Cyberpunk');
    expect(portraitPrompt).toContain('Silver cybernetic eye');

    const bgPrompt = buildBackgroundPromptFromScene({
      locationName: 'Sky-Dock',
      region: 'Sector 4',
      description: 'Rainy neon bay',
      genre: 'Cyberpunk',
    });
    expect(bgPrompt).toContain('Sky-Dock');

    const v4Payload = buildNovelAiRequestPayload({
      settings: { ...DEFAULT_NOVELAI_SETTINGS, model: 'nai-diffusion-4-5-full' },
      prompt: portraitPrompt,
      kind: 'portrait',
      seed: 12345,
    });
    expect(v4Payload.model).toBe('nai-diffusion-4-5-full');
    expect((v4Payload.parameters as Record<string, unknown>).params_version).toBe(3);
    expect((v4Payload.parameters as Record<string, unknown>).v4_prompt).toBeTruthy();

    const v3Payload = buildNovelAiRequestPayload({
      settings: { ...DEFAULT_NOVELAI_SETTINGS, model: 'nai-diffusion-3' },
      prompt: bgPrompt,
      kind: 'background',
      seed: 12345,
    });
    expect((v3Payload.parameters as Record<string, unknown>).v4_prompt).toBeUndefined();
    expect((v3Payload.parameters as Record<string, unknown>).width).toBe(1216);
  });
});
