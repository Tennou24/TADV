import { describe, expect, it } from 'vitest';
import rawRuleset from '../data/mmorpg-ruleset.json';
import rawWorldPack from '../data/mmorpg-world-pack.json';
import { createCustomWorldState, createEmptyWorldDraft, resolveWorldPackForState } from '../data/sandboxWorld';
import {
  createInitialGameState,
  dispatchGameAction,
  repairAndValidateTurnEnvelope,
} from '../engine';
import { WorldPack, WorldPackSchema } from '../types/game';
import { Ruleset, RulesetSchema } from '../types/ruleset';

const RULESET: Ruleset = RulesetSchema.parse(rawRuleset);
const PACK: WorldPack = WorldPackSchema.parse(rawWorldPack) as WorldPack;

function makeSandbox() {
  const draft = createEmptyWorldDraft();
  draft.worldName = 'Ironhaven';
  draft.startingLocationName = 'Crossroads Inn';
  draft.startingNodeType = 'town';
  draft.startingSafeZone = true;
  draft.protagonist.name = 'Kael';
  const state = createCustomWorldState(draft, RULESET, { campaignId: 'camp_norm_test', seed: 17 });
  return { state, pack: resolveWorldPackForState(state, PACK) };
}

describe('Universal LLM op normalizer & resilient runtime lookups', () => {
  it('normalizes messy combat, encounter, and enemy spec payloads without skipping', () => {
    let { state, pack } = makeSandbox();

    const env = repairAndValidateTurnEnvelope(
      JSON.stringify({
        segments: [
          { type: 'dialogue', speaker: 'Kael', speakerId: null, role: null, emotion: 'fierce', text: 'Draw steel!' },
          { type: 'narrative', text: 'Shadows leap from the rafters.' },
        ],
        engine_ops: [
          {
            op: 'Start_Combat',
            label: 'Rafter Ambush',
            stakes: 'non-lethal',
            enemies: [
              {
                name: 'Venom Assassin',
                count: '2',
                archetype: 'Assassin',
                threat: 'Mini-Boss',
                band: 'melee',
                element: 'poison',
                level: 4,
                blurb: null,
                signatureMove: 'Night Fang',
              },
              {
                name: 'Street Mage',
                count: 15,
                archetype: 'wizard',
                threat: 'normal',
                band: 'ranged',
                element: 'shadow',
                levelHint: null,
              },
            ],
          },
          {
            op: 'add_enemies',
            enemy: {
              name: 'Watch Hound',
              archetype: 'monster',
              threat: 'grunt',
              band: 'short',
              element: 'kinetic',
            },
            reason: 'Backup arrives',
          },
          {
            op: 'move',
            direction: 'forward',
          },
          {
            op: 'ad_hoc_action',
            target: 'Venom Assassin',
            action: 'Kicks a barrel into them',
            damage: '8',
          },
          {
            op: 'end_combat',
            outcome: 'negotiated',
            reason: 'Both sides lower weapons.',
          },
        ],
        turn_cost: 'action',
      }),
    );

    expect(env.ok).toBe(true);
    if (!env.ok) return;
    expect(env.envelope.warnings).toEqual([]);
    expect(env.envelope.segments.length).toBe(2);
    expect(env.envelope.engine_ops.length).toBe(5);

    const startOp = env.envelope.engine_ops[0];
    expect(startOp.op).toBe('start_encounter');
    if (startOp.op === 'start_encounter') {
      expect(startOp.stakes).toBe('non_lethal');
      expect(startOp.enemies?.[0].archetype).toBe('skirmisher');
      expect(startOp.enemies?.[0].threat).toBe('rare');
      expect(startOp.enemies?.[0].band).toBe('Melee');
      expect(startOp.enemies?.[0].element).toBe('acid');
      expect(startOp.enemies?.[0].count).toBe(2);
      expect(startOp.enemies?.[1].archetype).toBe('caster');
      expect(startOp.enemies?.[1].band).toBe('Far');
      expect(startOp.enemies?.[1].element).toBe('void');
      expect(startOp.enemies?.[1].count).toBe(8); // clamped from 15
    }

    // Start encounter hands off to BattleStage; mid-battle LLM combat ops (like end_combat) are skipped so battles are strictly played.
    state = dispatchGameAction(state, { type: 'APPLY_LLM_TURN', envelope: env.envelope }, RULESET, pack);
    expect(state.combat?.active).toBe(true);
    expect(state.feed[state.feed.length - 1]?.text ?? '').toBeDefined();
  });

  it('normalizes journal, clocks, items, shops, NPCs, companions, status, world, rest, XP, codex, and roll_request', () => {
    let { state, pack } = makeSandbox();

    const env = repairAndValidateTurnEnvelope(
      JSON.stringify({
        segments: [{ type: 'narration', text: 'Busy evening at the Crossroads.' }],
        engine_ops: [
          {
            op: 'create_story_arc',
            name: 'Ashen Conspiracy',
            summary: 'Someone is buying up every lantern in Ironhaven.',
            arcType: 'detective',
            deadlineDays: 500,
          },
          {
            op: 'update_story_arc',
            title: 'Ashen Conspiracy',
            summary: 'Spotted a hooded buyer.',
            consequenceFlags: { watch_alert: true, heat: 2 },
            nextStageTitle: 'Track the Cart',
            nextStageObjective: 'Follow the lantern wagon.',
          },
          {
            op: 'create_clock',
            title: 'Blackout Countdown',
            kind: 'danger',
            segments: 5,
          },
          {
            op: 'advance_clock',
            name: 'Blackout',
            amount: '2',
          },
          {
            op: 'give_item',
            name: 'Healing Tonic',
            type: 'potion',
            rarity: 'Fine',
            quantity: '3',
            value: 35,
            consumableEffect: { healHp: '25', mpRestore: null, cleanse: 'true' },
          },
          {
            op: 'give_item',
            name: 'Iron Dirk',
            type: 'dagger',
            rarity: 'uncommon',
            slot: 'weapon',
            statModifiers: { atk: '+4', def: null },
          },
          {
            op: 'register_shop',
            items: [
              { name: 'Lantern Oil', type: 'misc', rarity: 'ordinary', price: 15, baseValue: 0, qty: 4 },
            ],
          },
          {
            op: 'create_npc',
            name: 'Mira Vance',
            description: 'Sharp-eyed lantern smith.',
            profile: { age: 29, hairColor: 'auburn', weight: null },
          },
          {
            op: 'grant_affinity',
            name: 'Mira Vance',
            amount: '2',
          },
          {
            op: 'add_memory',
            name: 'Mira Vance',
            memory: 'Kael warned her about the hooded buyer.',
          },
          {
            op: 'set_mood',
            name: 'Mira Vance',
            emotion: 'grateful',
          },
          {
            op: 'recruit_companion',
            name: 'Mira Vance',
            role: 'engineer',
            profile: { age: 29, height: null },
            samples: 'Keep the wick trimmed.',
            addToParty: 'true',
          },
          {
            op: 'equip_item',
            character: 'Kael',
            name: 'Iron Dirk',
          },
          {
            op: 'adjust_hp',
            character: 'player',
            amount: '-10',
          },
          {
            op: 'apply_status',
            name: 'Kael',
            status: 'Poisoned',
            duration: '99',
          },
          {
            op: 'clear_status',
            name: 'Kael',
            status: 'Poisoned',
          },
          {
            op: 'discover_location',
            title: 'Lantern Alley',
            nodeType: 'alley',
            mode: 'discover',
            innCost: 900,
            hasShop: 'true',
            ambientNpcs: [{ name: 'Old Barnaby', blurb: null, profile: { age: 62 } }],
          },
          {
            op: 'give_gold',
            amount: '45',
            reason: 'Advance fee',
          },
          {
            op: 'give_xp',
            amount: 80,
            reason: 'Investigation milestone',
          },
          {
            op: 'pass_time',
            hours: 2,
          },
          {
            op: 'rest',
            type: 'overnight',
          },
          {
            op: 'set_flag',
            key: 'lantern_lead_opened',
          },
        ],
        codex_ops: [
          {
            op: 'add_fact',
            name: 'Lantern Shortage',
            category: 'clue',
            description: 'Every oil merchant has been bought out.',
            keywords: 'lantern, shortage',
            visibility: 'public',
            pinned: 'true',
          },
        ],
        roll_request: {
          name: 'Spot the Tail',
          formula: '1d20+3',
          dc: '14',
          advantageMode: 'adv',
          actorId: null,
        },
        turn_cost: 'action',
      }),
    );

    expect(env.ok).toBe(true);
    if (!env.ok) return;
    expect(env.envelope.warnings).toEqual([]);
    expect(env.envelope.engine_ops.length).toBe(22);
    expect(env.envelope.codex_ops.length).toBe(1);
    expect(env.envelope.roll_request?.dc).toBe(14);
    expect(env.envelope.roll_request?.advantageMode).toBe('advantage');

    const prevWarnings = state.feed.filter((f) => f.kind === 'warning').length;
    state = dispatchGameAction(state, { type: 'APPLY_LLM_TURN', envelope: env.envelope }, RULESET, pack);
    const newWarnings = state.feed.filter((f) => f.kind === 'warning').slice(prevWarnings);
    expect(newWarnings).toEqual([]);

    expect(state.storyArcs[0].title).toBe('Ashen Conspiracy');
    expect(state.storyArcs[0].arcType).toBe('mystery');
    expect(state.storyArcs[0].consequenceFlags).toEqual({ watch_alert: 'true', heat: '2' });
    expect(state.storyClocks?.[0].segments).toBe(6); // snapped from 5 -> 6
    expect(state.storyClocks?.[0].filled).toBe(2);
    expect(state.partyIds.length).toBe(2);
    expect(state.dialogueFlags).toContain('lantern_lead_opened');
    expect(state.codex.some((c) => c.title === 'Lantern Shortage' && c.category === 'rumor')).toBe(true);
    const currentNode = state.dynamicNodes.find((n) => n.id === state.currentNodeId);
    expect(currentNode?.exits.some((ex) => ex.label.includes('Lantern Alley'))).toBe(true);
  });

  it('resolves talk_ambient, accept_bounty, and use_item by name without skipped_op warnings', () => {
    let state = createInitialGameState(RULESET, PACK, { seed: 31 });
    const startNode = PACK.nodes.find((n) => n.id === state.currentNodeId)!;
    const amb = startNode.ambientNpcs[0];
    const availQuest = state.bounties.find((b) => b.status === 'available');
    expect(amb).toBeTruthy();
    expect(availQuest).toBeTruthy();

    const env = repairAndValidateTurnEnvelope(
      JSON.stringify({
        segments: [{ type: 'narration', text: 'You speak with the local contact and take the job.' }],
        engine_ops: [
          { op: 'talk_ambient', name: amb.name },
          { op: 'accept_bounty', title: availQuest!.title },
        ],
        turn_cost: 'action',
      }),
    );
    expect(env.ok).toBe(true);
    if (!env.ok) return;
    expect(env.envelope.warnings).toEqual([]);

    state = dispatchGameAction(state, { type: 'APPLY_LLM_TURN', envelope: env.envelope }, RULESET, PACK);
    expect(state.feed.some((f) => f.kind === 'warning')).toBe(false);
    expect(state.bounties.find((b) => b.id === availQuest!.id)?.status).toBe('active');
  });

  it('still skips genuinely unknown ops and malformed payloads with descriptive issue details', () => {
    const env = repairAndValidateTurnEnvelope(
      JSON.stringify({
        segments: [
          { type: 'narration', text: 'Valid line.' },
          { type: 'bad_type', text: 'Invalid segment type.' },
        ],
        engine_ops: [
          { op: 'totally_made_up_op', x: 1 },
          { op: 'adjust_currency', delta: 'not-a-number' },
        ],
        codex_ops: [{ op: 'record_fact', title: 'Missing summary' }],
        roll_request: { dc: 12 },
        turn_cost: 'free',
      }),
    );

    expect(env.ok).toBe(true);
    if (!env.ok) return;
    expect(env.envelope.segments.length).toBe(1);
    expect(env.envelope.engine_ops.length).toBe(0);
    expect(env.envelope.codex_ops.length).toBe(0);
    expect(env.envelope.roll_request).toBeUndefined();
    expect(env.envelope.warnings.some((w) => w.includes('Skipped op "totally_made_up_op"'))).toBe(true);
    expect(env.envelope.warnings.some((w) => w.includes('Skipped op "adjust_currency"') && w.includes('delta'))).toBe(true);
    expect(env.envelope.warnings.some((w) => w.includes('Skipped invalid codex_op #1') && w.includes('summary'))).toBe(true);
    expect(env.envelope.warnings.some((w) => w.includes('Skipped malformed roll_request') && w.includes('label'))).toBe(true);
  });
});
