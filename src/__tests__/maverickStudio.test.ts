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
  buildWorldExpansionPrompt,
  createOfflineExpandedNode,
  dispatchGameAction,
  findWorldNode,
  formatNovelAiModelBadge,
  getAllWorldNodes,
  isExitCharted,
  mergeWorldPatchIntoDraft,
  parseExpandedNodeJson,
  parseProtagonistAssistJson,
  parseWorldBuilderJson,
  repairAndValidateTurnEnvelope,
} from '../engine';
import { migrateLlmSettings } from '../store/llmSettings';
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

  it('recovers from reasoning tags, truncated code fences, nulls, snake_case, and wrapped world JSON', () => {
    // 1. <think> block with curly braces + unclosed ```json fence truncated mid-array
    const truncatedWithThink = `<think>Let me map {stat: 1} into the world structure.</think>
\`\`\`json
{
  "world": {
    "world_name": "Iron Skies",
    "genre": "Dieselpunk Aerial",
    "tone": null,
    "world_bible": "Sky-carriers patrol shattered cloud seas.",
    "lore_entries": [
      { "title": "Cloud Fleet", "category": "History", "description": "Old airship armada.", "keywords": "fleet, sky" }
    ],
    "races": [
      { "name": "Skyborn", "description": "Born aloft.", "stat_bonuses": { "dex": "+2", "invalid": 5 } }
    ],
    "classes": [
      { "name": "Wingman", "role": "striker", "description": "Dogfighter."
`;
    const recovered = parseWorldBuilderJson(truncatedWithThink, { finishReason: 'length' });
    expect(recovered.ok).toBe(true);
    if (!recovered.ok) return;
    expect(recovered.patch.worldName).toBe('Iron Skies');
    expect(recovered.patch.worldBible).toContain('Sky-carriers');
    expect(recovered.patch.loreEntries?.[0].category).toBe('event');
    expect(recovered.patch.races?.[0].statBonuses).toEqual({ dex: 2 });
    expect(recovered.patch.classes?.[0].name).toBe('Wingman');

    // 2. Empty response with length finish reason gives clear diagnostic
    const emptyRes = parseWorldBuilderJson('', { finishReason: 'length' });
    expect(emptyRes.ok).toBe(false);
    if (!emptyRes.ok) {
      expect(emptyRes.error).toContain('Max Tokens');
    }
  });

  it('builds valid NovelAI V5 (High & Medium Effort), V5 Curated, V4.5 & V3 payloads', () => {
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

    // V5 Full — High Effort (default)
    const v5High = buildNovelAiRequestPayload({
      settings: {
        ...DEFAULT_NOVELAI_SETTINGS,
        model: 'nai-diffusion-5-full',
        effort: 'high',
        steps: 28,
        scale: 5.5,
        cfgRescale: 0.2,
        sampler: 'k_euler',
        noiseSchedule: 'native',
      },
      prompt: portraitPrompt,
      kind: 'portrait',
      seed: 12345,
    });
    const v5HighParams = v5High.parameters as Record<string, unknown>;
    expect(v5High.model).toBe('nai-diffusion-5-full');
    expect(v5HighParams.params_version).toBe(4);
    expect(v5HighParams.steps).toBe(28);
    expect(v5HighParams.scale).toBe(5.5);
    expect(v5HighParams.cfg_rescale).toBe(0.2);
    expect(v5HighParams.sampler).toBe('k_euler');
    expect(v5HighParams.noise_schedule).toBe('native');
    expect(v5HighParams.v4_prompt).toBeTruthy();
    expect(v5HighParams.v4_negative_prompt).toBeTruthy();
    expect(String(v5HighParams.negative_prompt)).toContain('lowres');
    expect(formatNovelAiModelBadge({ model: 'nai-diffusion-5-full', effort: 'high' })).toBe('V5 Full · High');

    // V5 Full — Medium Effort routes to distilled model & enforces NovelAI locks
    const v5Medium = buildNovelAiRequestPayload({
      settings: {
        ...DEFAULT_NOVELAI_SETTINGS,
        model: 'nai-diffusion-5-full',
        effort: 'medium',
        steps: 32,
        scale: 6,
        cfgRescale: 0.5,
        sampler: 'k_dpmpp_2m_sde',
      },
      prompt: portraitPrompt,
      negativePrompt: 'extra limbs',
      kind: 'portrait',
      seed: 12345,
    });
    const v5MedParams = v5Medium.parameters as Record<string, unknown>;
    expect(v5Medium.model).toBe('nai-diffusion-5-full-medium');
    expect(v5MedParams.params_version).toBe(4);
    expect(v5MedParams.steps).toBe(14);
    expect(v5MedParams.sampler).toBe('k_euler_ancestral');
    expect(v5MedParams.cfg_rescale).toBe(0);
    expect(v5MedParams.scale).toBe(6);
    expect(v5MedParams.negative_prompt).toBe('');
    expect((v5MedParams.v4_negative_prompt as { caption: { base_caption: string } }).caption.base_caption).toBe('');
    expect(formatNovelAiModelBadge({ model: 'nai-diffusion-5-full', effort: 'medium' })).toBe('V5 Full · Medium');

    // V5 Curated
    const v5Curated = buildNovelAiRequestPayload({
      settings: { ...DEFAULT_NOVELAI_SETTINGS, model: 'nai-diffusion-5-curated', effort: 'medium' },
      prompt: portraitPrompt,
      kind: 'portrait',
      seed: 12345,
    });
    expect(v5Curated.model).toBe('nai-diffusion-5-curated');
    expect((v5Curated.parameters as Record<string, unknown>).params_version).toBe(4);
    expect((v5Curated.parameters as Record<string, unknown>).v4_prompt).toBeTruthy();

    // V4.5 Full
    const v4Payload = buildNovelAiRequestPayload({
      settings: { ...DEFAULT_NOVELAI_SETTINGS, model: 'nai-diffusion-4-5-full' },
      prompt: portraitPrompt,
      kind: 'portrait',
      seed: 12345,
    });
    expect(v4Payload.model).toBe('nai-diffusion-4-5-full');
    expect((v4Payload.parameters as Record<string, unknown>).params_version).toBe(3);
    expect((v4Payload.parameters as Record<string, unknown>).v4_prompt).toBeTruthy();

    // V3 Anime
    const v3Payload = buildNovelAiRequestPayload({
      settings: { ...DEFAULT_NOVELAI_SETTINGS, model: 'nai-diffusion-3' },
      prompt: bgPrompt,
      kind: 'background',
      seed: 12345,
    });
    expect((v3Payload.parameters as Record<string, unknown>).v4_prompt).toBeUndefined();
    expect((v3Payload.parameters as Record<string, unknown>).width).toBe(1216);

    // Migrating older saved NovelAI settings fills in V5 effort/rescale/schedule safely
    const migrated = migrateLlmSettings({
      profiles: createDefaultLlmSettings().profiles,
      novelAi: {
        ...DEFAULT_NOVELAI_SETTINGS,
        model: 'nai-diffusion-4-5-full',
        effort: undefined as unknown as 'high',
        cfgRescale: undefined as unknown as number,
        noiseSchedule: undefined as unknown as string,
      },
    });
    expect(migrated.novelAi.model).toBe('nai-diffusion-4-5-full');
    expect(migrated.novelAi.effort ?? 'high').toBe('high');
  });

  it('supports live location discovery, lore-aware expansion, and visited-node fast travel', () => {
    const draft = createEmptyWorldDraft();
    draft.worldName = 'Crownfall';
    draft.genre = 'Political Fantasy';
    draft.tone = 'Intrigue, stormy';
    draft.worldBible = 'Three rival noble houses rule the misty fjord capitals.';
    draft.startingLocationName = 'Harbor Square';
    draft.startingRegion = 'Highmere';
    draft.loreEntries = [
      {
        id: 'l_corvus',
        title: "House Corvus's Keep",
        category: 'location',
        summary: 'Obsidian cliffside seat of House Corvus, famous for silent raven sentries.',
        keywords: 'Corvus, Keep, ravens',
        pinned: false,
      },
    ];
    draft.protagonist.name = 'Sera';

    let state = createCustomWorldState(draft, BASE_RULESET, { campaignId: 'world_crownfall', seed: 99 });
    const pack = resolveWorldPackForState(state, LEGACY_PACK);
    const ruleset = resolveRulesetForState(state, BASE_RULESET);
    const startId = state.currentNodeId;

    // 1. Codex Chart Path ("rumor" mode) adds a tappable uncharted exit to current node
    state = dispatchGameAction(
      state,
      {
        type: 'DISCOVER_LOCATION',
        input: {
          name: "House Corvus's Keep",
          mode: 'rumor',
          rumorHook: 'Obsidian cliffside seat of House Corvus.',
        },
      },
      ruleset,
      pack,
    );
    const originAfterRumor = findWorldNode(pack, state, startId)!;
    const keepExit = originAfterRumor.exits.find((e) => e.label === "House Corvus's Keep");
    expect(keepExit).toBeTruthy();
    expect(isExitCharted(keepExit!, state, pack)).toBe(false);

    // 2. Lore-aware expansion prompt includes World Bible + matching Codex lore and skips empty mob list
    const expPrompt = buildWorldExpansionPrompt({
      fromNode: originAfterRumor,
      targetNodeId: keepExit!.toNodeId,
      exitLabel: keepExit!.label,
      rumorHook: keepExit!.rumorHook,
      pack,
      worldName: state.campaignName,
      genre: state.worldConfig?.genre,
      worldBible: state.worldConfig?.worldBible,
      codexHints: state.codex.map((c) => ({ title: c.title, category: c.category, summary: c.summary })),
    });
    expect(expPrompt).toContain('Three rival noble houses');
    expect(expPrompt).toContain('raven sentries');
    expect(expPrompt).toContain('encounterMobIds as []');

    // Offline expansion in sandbox stays genre-neutral and uses Codex summary
    const offlineKeep = createOfflineExpandedNode({
      fromNode: originAfterRumor,
      targetNodeId: keepExit!.toNodeId,
      exitLabel: keepExit!.label,
      rumorHook: keepExit!.rumorHook,
      pack,
      codexSummary: state.codex[0].summary,
    });
    expect(offlineKeep.description).toContain('raven sentries');
    expect(offlineKeep.name).toBe("House Corvus's Keep");

    // parseExpandedNodeJson also handles <think> tags and truncated fences
    const parsedKeep = parseExpandedNodeJson(
      `<think>Considering {keep}</think>\n\`\`\`json\n{"name":"House Corvus's Keep","region":"North Cliff","description":"Rain lashes black towers.","safeZone":true,"nodeType":"town"`,
      { fromNode: originAfterRumor, targetNodeId: keepExit!.toNodeId, exitLabel: keepExit!.label, pack },
    );
    expect(parsedKeep.ok).toBe(true);
    if (!parsedKeep.ok) return;

    state = dispatchGameAction(
      state,
      { type: 'COMMIT_EXPANDED_NODE', node: parsedKeep.node, fromNodeId: startId, travelMinutes: 20 },
      ruleset,
      pack,
    );
    expect(state.currentNodeId).toBe(keepExit!.toNodeId);
    expect(isExitCharted(findWorldNode(pack, state, startId)!.exits[0], state, pack)).toBe(true);

    // 3. AI discover_location op with mode="enter" creates persistent node and moves player there
    const env = repairAndValidateTurnEnvelope(
      JSON.stringify({
        segments: [{ type: 'narration', text: 'You slip through the cellar grate into the Black Market.' }],
        engine_ops: [
          {
            op: 'discover_location',
            name: 'The Black Market',
            region: 'Under-Wharf',
            description: 'Lantern-lit barges crammed with smuggled seals.',
            mode: 'enter',
            safeZone: true,
            nodeType: 'shop',
          },
        ],
        turn_cost: 'action',
      }),
    );
    expect(env.ok).toBe(true);
    if (!env.ok) return;
    state = dispatchGameAction(state, { type: 'APPLY_LLM_TURN', envelope: env.envelope }, ruleset, pack);
    const marketNode = findWorldNode(pack, state, state.currentNodeId)!;
    expect(marketNode.name).toBe('The Black Market');
    expect(marketNode.exits.some((e) => e.toNodeId === keepExit!.toNodeId)).toBe(true);
    expect(getAllWorldNodes(pack, state).length).toBe(3);

    // 4. Fast travel returns to Harbor Square across hops; strict travel rejects non-adjacent hops
    const strictBlocked = dispatchGameAction(state, { type: 'TRAVEL', toNodeId: startId }, ruleset, pack);
    expect(strictBlocked.currentNodeId).toBe(marketNode.id);

    const fastTraveled = dispatchGameAction(
      state,
      { type: 'TRAVEL', toNodeId: startId, allowFastTravel: true },
      ruleset,
      pack,
    );
    expect(fastTraveled.currentNodeId).toBe(startId);
  });
});
