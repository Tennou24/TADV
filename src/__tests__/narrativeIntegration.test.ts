import { describe, expect, it } from 'vitest';
import { createDefaultLlmSettings, CURRENT_PROMPT_CONTRACT_VERSION, resolveProfileForTask } from '../data/llmDefaults';
import rawRuleset from '../data/mmorpg-ruleset.json';
import rawWorldPack from '../data/mmorpg-world-pack.json';
import {
  createCustomWorldState,
  createEmptyWorldDraft,
  resolveRulesetForState,
  resolveWorldPackForState,
  WORLD_MECHANIC_PRESETS,
} from '../data/sandboxWorld';
import {
  buildCacheFirstMessages,
  createCodexEntry,
  dispatchGameAction,
  findWorldNode,
  mergeWorldPatchIntoDraft,
  parseWorldBuilderJson,
  repairAndValidateTurnEnvelope,
} from '../engine';
import { migrateLlmSettings } from '../store/llmSettings';
import { WorldPack, WorldPackSchema } from '../types/game';
import { Ruleset, RulesetSchema } from '../types/ruleset';

const RULESET: Ruleset = RulesetSchema.parse(rawRuleset);
const PACK: WorldPack = WorldPackSchema.parse(rawWorldPack) as WorldPack;

function makeSandbox() {
  const draft = createEmptyWorldDraft();
  draft.worldName = 'Neon Harbor';
  draft.genre = 'Cyberpunk Noir';
  draft.gameMode = 'slice_of_life';
  draft.mechanics.currencyName = 'Credits';
  draft.mechanics.currencyShortLabel = 'cr';
  draft.mechanics.startingCurrency = 100;
  draft.startingLocationName = 'Rainy Ramen Stall';
  draft.startingNodeType = 'town';
  draft.startingSafeZone = true;
  draft.protagonist.name = 'Vex';
  const state = createCustomWorldState(draft, RULESET, { campaignId: 'camp_int_test', seed: 77 });
  const ruleset = resolveRulesetForState(state, RULESET);
  const pack = resolveWorldPackForState(state, PACK);
  return { state, ruleset, pack };
}

describe('Phase 6: Dynamic Economy, Living Cast, Time/Rest, vit/con Fix, Codex Dedup & Prompt Contract v2', () => {
  it('supports grant_item, equip_item, remove_item, adjust_currency, and register_shop in Sandbox', () => {
    let { state, ruleset, pack } = makeSandbox();

    const env = repairAndValidateTurnEnvelope(
      JSON.stringify({
        segments: [{ type: 'narration', text: 'The fixer hands over a chrome dagger and opens a back-alley shop.' }],
        engine_ops: [
          {
            op: 'grant_item',
            name: 'Chrome Dagger',
            type: 'weapon',
            rarity: 'uncommon',
            slot: 'weapon',
            qty: 1,
            baseValue: 40,
            statModifiers: { atk: 4 },
          },
          { op: 'equip_item', name: 'Chrome Dagger' },
          { op: 'adjust_currency', delta: 9999, reason: 'bounty bonus' }, // clamped to +500
          {
            op: 'register_shop',
            items: [{ name: 'Stim Injector', type: 'consumable', qty: 2, baseValue: 25 }],
          },
          {
            op: 'grant_item',
            name: 'Spare Fuse',
            type: 'material',
            qty: 3,
          },
          { op: 'remove_item', name: 'Spare Fuse', qty: 1 },
        ],
        turn_cost: 'action',
      }),
    );
    expect(env.ok).toBe(true);
    if (!env.ok) return;

    state = dispatchGameAction(state, { type: 'APPLY_LLM_TURN', envelope: env.envelope }, ruleset, pack);
    pack = resolveWorldPackForState(state, PACK);

    expect(state.dynamicItems?.some((i) => i.name === 'Chrome Dagger')).toBe(true);
    expect(state.entities.pc_protagonist.equipment.weapon).toBeTruthy();
    expect(state.currencies.gold).toBe(600); // 100 + clamped 500
    expect(findWorldNode(pack, state, state.currentNodeId)?.hasShop).toBe(true);
    expect(state.shopStock[state.currentNodeId]?.length).toBe(1);
    const fuse = state.dynamicItems!.find((i) => i.name === 'Spare Fuse')!;
    expect(state.inventory.find((e) => e.itemId === fuse.id)?.qty).toBe(2);
  });

  it('supports spawn_npc, ambient affinity/memory/mood, recruit_companion promotion, leave_party, status ops, and set_flag', () => {
    let { state, ruleset, pack } = makeSandbox();

    const s1 = repairAndValidateTurnEnvelope(
      JSON.stringify({
        segments: [{ type: 'narration', text: 'A courier slides onto the stool beside you.' }],
        engine_ops: [
          {
            op: 'spawn_npc',
            name: 'Nadia',
            blurb: 'Courier carrying encrypted drives.',
            profile: { gender: 'Female', age: '26', hairColor: 'Silver', outfit: 'rain slicker' },
          },
          { op: 'grant_affinity', entityId: 'Nadia', delta: 4 },
          { op: 'add_npc_memory', entityId: 'Nadia', note: 'Shared hot broth in the rain.' },
          { op: 'set_mood', entityId: 'Nadia', mood: 'Warm' },
          { op: 'set_flag', flag: 'met_nadia_courier' },
          { op: 'apply_status', entityId: 'pc_protagonist', statusKey: 'shielded', duration: 2 },
        ],
        turn_cost: 'free',
      }),
    );
    expect(s1.ok).toBe(true);
    if (!s1.ok) return;

    state = dispatchGameAction(state, { type: 'APPLY_LLM_TURN', envelope: s1.envelope }, ruleset, pack);
    const amb = findWorldNode(pack, state, state.currentNodeId)?.ambientNpcs.find((n) => n.name === 'Nadia')!;
    expect(amb).toBeTruthy();
    expect(state.ambientNpcState?.[amb.id]?.affinity).toBe(4);
    expect(state.ambientNpcState?.[amb.id]?.mood).toBe('Warm');
    expect(state.dialogueFlags).toContain('met_nadia_courier');
    expect(state.entities.pc_protagonist.statuses.some((s) => s.key === 'shielded')).toBe(true);

    // Promote Nadia into a Tier 2 companion (preserving profile/affinity/memories) & clear status
    const s2 = repairAndValidateTurnEnvelope(
      JSON.stringify({
        segments: [{ type: 'speech', speaker: 'Nadia', text: 'Count me in.' }],
        engine_ops: [
          { op: 'recruit_companion', name: 'Nadia', role: 'DPS', addToParty: true },
          { op: 'clear_status', entityId: 'pc_protagonist', statusKey: 'shielded' },
        ],
        turn_cost: 'action',
      }),
    );
    expect(s2.ok).toBe(true);
    if (!s2.ok) return;
    state = dispatchGameAction(state, { type: 'APPLY_LLM_TURN', envelope: s2.envelope }, ruleset, pack);
    const nadia = Object.values(state.entities).find((e) => e.name === 'Nadia')!;
    expect(nadia).toBeTruthy();
    expect(state.partyIds).toContain(nadia.id);
    expect(nadia.profile?.hairColor).toBe('Silver');
    expect(nadia.affinity).toBe(4);
    expect(nadia.memoryNotes?.length).toBe(1);
    expect(nadia.skillTree?.paths.length).toBe(3);
    expect(state.entities.pc_protagonist.statuses.some((s) => s.key === 'shielded')).toBe(false);

    // Bench via leave_party
    const s3 = repairAndValidateTurnEnvelope(
      JSON.stringify({
        segments: [{ type: 'narration', text: 'Nadia waits at the safehouse.' }],
        engine_ops: [{ op: 'leave_party', name: 'Nadia' }],
        turn_cost: 'free',
      }),
    );
    expect(s3.ok).toBe(true);
    if (!s3.ok) return;
    state = dispatchGameAction(state, { type: 'APPLY_LLM_TURN', envelope: s3.envelope }, ruleset, pack);
    expect(state.partyIds).not.toContain(nadia.id);
    expect(state.benchedCompanionIds).toContain(nadia.id);
  });

  it('handles advance_time, rest, safe-zone town REST_INN, grant_xp, and discover_location hooks', () => {
    let { state, ruleset, pack } = makeSandbox();
    const startMin = state.clock.totalMinutes;

    // Damage player first
    state = {
      ...state,
      entities: {
        ...state.entities,
        pc_protagonist: {
          ...state.entities.pc_protagonist,
          pools: { hp: 10, mp: 2 },
        },
      },
    };

    const env = repairAndValidateTurnEnvelope(
      JSON.stringify({
        segments: [{ type: 'narration', text: 'You rest briefly, then enter the clinic.' }],
        engine_ops: [
          { op: 'advance_time', minutes: 30 },
          { op: 'rest', kind: 'short' },
          { op: 'grant_xp', tier: 'minor', reason: 'clue found' },
          {
            op: 'discover_location',
            name: 'Neon Clinic',
            mode: 'enter',
            travelMinutes: 20,
            hasShop: true,
            safeZone: true,
          },
        ],
        turn_cost: 'action',
      }),
    );
    expect(env.ok).toBe(true);
    if (!env.ok) return;
    state = dispatchGameAction(state, { type: 'APPLY_LLM_TURN', envelope: env.envelope }, ruleset, pack);
    expect(state.clock.totalMinutes).toBe(startMin + 30 + 60 + 20);
    expect(state.entities.pc_protagonist.pools.hp).toBeGreaterThan(10);
    expect(state.entities.pc_protagonist.xp).toBeGreaterThan(0);
    const clinic = findWorldNode(pack, state, state.currentNodeId)!;
    expect(clinic.name).toBe('Neon Clinic');
    expect(clinic.hasShop).toBe(true);

    // Safe-zone town REST_INN works without Wayfarer Inn or innCost
    state = dispatchGameAction(state, { type: 'TRAVEL', toNodeId: 'Rainy Ramen Stall' }, ruleset, pack);
    expect(state.currentNodeId).toBe('node_origin');
    state = dispatchGameAction(state, { type: 'REST_INN' }, ruleset, pack);
    expect(state.entities.pc_protagonist.pools.hp).toBe(state.entities.pc_protagonist.derived.max_hp);
  });

  it('fixes vit vs con attribute mapping, deduplicates Codex titles, and auto-upgrades promptContractVersion to v2', () => {
    // 1. All presets use vit (no con/cha)
    for (const preset of WORLD_MECHANIC_PRESETS) {
      expect(Object.keys(preset.attributeLabels)).toContain('vit');
      expect(Object.keys(preset.attributeLabels)).not.toContain('con');
    }

    // 2. LLM "con" aliases cleanly to "vit"
    const wb = parseWorldBuilderJson(
      JSON.stringify({
        worldName: 'Iron City',
        races: [{ name: 'Cyborg', description: 'Augmented', statBonuses: { con: 2 } }],
        mechanics: { attributeLabels: { con: { label: 'Chassis', shortLabel: 'CHS' } } },
      }),
    );
    expect(wb.ok).toBe(true);
    if (!wb.ok) return;
    expect(wb.patch.races?.[0].statBonuses?.vit).toBe(2);
    expect(wb.patch.mechanics?.attributeLabels?.vit?.label).toBe('Chassis');
    const merged = mergeWorldPatchIntoDraft(createEmptyWorldDraft(), wb.patch, 'overwrite_present').draft;
    expect(merged.mechanics.attributeLabels.vit.label).toBe('Chassis');

    // 3. Codex deduplicates by normalized title
    const c1 = createCodexEntry(
      [],
      { title: 'Red Lantern', category: 'faction', summary: 'Smugglers', keywords: ['port'], linkedEntityIds: [], visibility: 'player', pinned: false },
      1,
    );
    const c2 = createCodexEntry(
      c1.entries,
      { title: '  red lantern ', category: 'faction', summary: 'Smugglers in Dock 4', keywords: ['dock4'], linkedEntityIds: [], visibility: 'player', pinned: true },
      c1.nextIdCounter,
    );
    expect(c2.entries.length).toBe(1);
    expect(c2.entries[0].keywords).toEqual(['port', 'dock4']);
    expect(c2.entries[0].pinned).toBe(true);

    // 4. promptContractVersion migration refreshes legacy main_rp/intent_parser while preserving API profiles
    const legacySettings = createDefaultLlmSettings();
    legacySettings.promptContractVersion = 1;
    legacySettings.profiles[0].apiKey = 'sk-keep-me';
    legacySettings.promptBlocksByTask.main_rp[0].content = 'OLD CONTRACT';
    const migrated = migrateLlmSettings(legacySettings);
    expect(migrated.promptContractVersion).toBe(CURRENT_PROMPT_CONTRACT_VERSION);
    expect(migrated.profiles[0].apiKey).toBe('sk-keep-me');
    expect(migrated.promptBlocksByTask.main_rp[0].content).toContain('CRITICAL COMBAT TRIGGER RULE');

    // 5. Mode propagates into volatile scene snapshot without breaking BP1/BP2
    const { state, ruleset, pack } = makeSandbox();
    const built = buildCacheFirstMessages({
      task: 'main_rp',
      state,
      ruleset,
      pack,
      settings: migrated,
      profile: resolveProfileForTask(migrated, 'main_rp'),
      userMessage: 'Grab ramen.',
      targetId: 'all',
    });
    expect(JSON.stringify(built.messages[built.messages.length - 1])).toContain('Mode: slice_of_life');
  });
});
