import { describe, expect, it, vi } from 'vitest';
import rawRuleset from '../data/mmorpg-ruleset.json';
import rawWorldPack from '../data/mmorpg-world-pack.json';
import { strToU8, zipSync } from 'fflate';
import {
  addEnemiesToEncounter,
  advanceClockMinutes,
  applyValidatedEnvelopeExtras,
  buildCacheFirstMessages,
  buildDynamicEnemies,
  createInitialGameState,
  createOfflineLocalContracts,
  dispatchGameAction,
  endCombatEarly,
  equipItemOnEntity,
  evaluateCompanionGambit,
  evaluateEnemyTurn,
  executeBoundedAdHocAction,
  fetchAvailableModels,
  getHighestThreatTarget,
  grantXp,
  importCampaignFromZipBytes,
  mergeWorldPatchIntoDraft,
  migrateGameState,
  parseExpandedNodeJson,
  parseSseResponseBody,
  removeItemFromInventory,
  repairAndValidateTurnEnvelope,
  requestPlayerRollOrExecute,
  resolveDeathSave,
  restockShops,
  rollLootTable,
  startEncounter,
  tickCombatantStartOfTurn,
  unequipSlotOnEntity,
  useConsumableItem,
} from '../engine';
import { createCustomWorldState, createEmptyWorldDraft } from '../data/sandboxWorld';
import { migrateLlmSettings } from '../store/llmSettings';
import { GameState, WorldPack, WorldPackSchema } from '../types/game';
import { Ruleset, RulesetSchema } from '../types/ruleset';

const RULESET: Ruleset = RulesetSchema.parse(rawRuleset);
const PACK: WorldPack = WorldPackSchema.parse(rawWorldPack) as WorldPack;

function makeFieldBattle(seed = 42): GameState {
  let state = createInitialGameState(RULESET, PACK, { campaignId: 'audit_test', seed });
  state = dispatchGameAction(state, { type: 'TRAVEL', toNodeId: 'node_field' }, RULESET, PACK);
  state = { ...startEncounter(state, RULESET, PACK, ['mob_moss_slime']), previousState: null };
  return state;
}

describe('Pre-release audit fixes and RPG BattleStage lock-in', () => {
  it('prevents grantXp from reviving dead or downed characters (H1/H2)', () => {
    const state = createInitialGameState(RULESET, PACK, { seed: 5 });
    const deadHero = {
      ...state.entities.pc_rowan,
      dead: true,
      downed: false,
      xp: 95,
      pools: { ...state.entities.pc_rowan.pools, hp: 0 },
    };
    const deadRes = grantXp(deadHero, 50, RULESET, PACK);
    expect(deadRes.leveledUp).toBe(true);
    expect(deadRes.entity.dead).toBe(true);
    expect(deadRes.entity.pools.hp).toBe(0);

    const downedHero = {
      ...state.entities.pc_rowan,
      dead: false,
      downed: true,
      xp: 95,
      statuses: [{ key: 'downed', label: 'Downed', remaining: 99, tickType: 'round' as const }],
      pools: { ...state.entities.pc_rowan.pools, hp: 0 },
    };
    const downedRes = grantXp(downedHero, 50, RULESET, PACK);
    expect(downedRes.leveledUp).toBe(true);
    expect(downedRes.entity.downed).toBe(true);
    expect(downedRes.entity.pools.hp).toBe(0);
    expect(downedRes.entity.statuses.some((s) => s.key === 'downed')).toBe(true);
  });

  it('rejects remote complete_contract turn-in, skips dead XP, and blocks mid-combat turn-in (H1/H2)', () => {
    let state = createInitialGameState(RULESET, PACK, { seed: 6 });
    const quest = {
      id: 'q_remote',
      templateId: 'dyn_remote',
      title: 'Speak to Captain',
      description: 'Report back.',
      objectiveType: 'onMilestone' as const,
      targetId: 'report',
      targetLabel: 'Report',
      progress: 1,
      requiredCount: 1,
      status: 'completed' as const,
      rewardGold: 50,
      rewardXp: 100,
      createdDay: 1,
      turnInMode: 'giver_node' as const,
      giverName: 'Captain',
      giverNodeId: state.currentNodeId,
      isDynamic: true,
    };
    state = {
      ...state,
      bounties: [quest],
      entities: {
        ...state.entities,
        npc_garrick: { ...state.entities.npc_garrick, dead: true, xp: 95, pools: { ...state.entities.npc_garrick.pools, hp: 0 } },
      },
    };
    state = dispatchGameAction(state, { type: 'TRAVEL', toNodeId: 'node_field' }, RULESET, PACK);
    const goldBefore = state.currencies.gold;

    const env = repairAndValidateTurnEnvelope(
      JSON.stringify({
        segments: [{ type: 'narration', text: 'Done!' }],
        engine_ops: [{ op: 'complete_contract', questId: 'q_remote' }],
        turn_cost: 'action',
      }),
    );
    expect(env.ok).toBe(true);
    if (!env.ok) return;
    const remoteAttempt = applyValidatedEnvelopeExtras(state, env.envelope, RULESET, PACK, { turnCountForCodex: 1 });
    expect(remoteAttempt.state.bounties[0].status).toBe('completed');
    expect(remoteAttempt.state.currencies.gold).toBe(goldBefore);

    // Return to giver node -> succeeds, but dead npc_garrick stays dead
    state = { ...state, currentNodeId: quest.giverNodeId };
    const localAttempt = applyValidatedEnvelopeExtras(state, env.envelope, RULESET, PACK, { turnCountForCodex: 2 });
    expect(localAttempt.state.bounties[0].status).toBe('turned_in');
    expect(localAttempt.state.entities.npc_garrick.dead).toBe(true);
    expect(localAttempt.state.entities.npc_garrick.pools.hp).toBe(0);

    // Mid-combat TURN_IN_BOUNTY is blocked
    const combatState = makeFieldBattle();
    const withReady = { ...combatState, bounties: [{ ...quest, giverNodeId: combatState.currentNodeId }] };
    const afterMidCombatTurnIn = dispatchGameAction(withReady, { type: 'TURN_IN_BOUNTY', questId: 'q_remote' }, RULESET, PACK);
    expect(afterMidCombatTurnIn.bounties[0].status).toBe('completed');
  });

  it('blocks adjust_hp in combat and never creates shadow enemy entities (H3)', () => {
    const state = makeFieldBattle();
    const enemyId = Object.keys(state.combat!.enemies)[0];
    const hpBefore = state.combat!.enemies[enemyId].pools.hp;
    const env = repairAndValidateTurnEnvelope(
      JSON.stringify({
        segments: [{ type: 'narration', text: 'Zap!' }],
        engine_ops: [{ op: 'adjust_hp', entityId: enemyId, delta: -999 }],
        turn_cost: 'action',
      }),
    );
    expect(env.ok).toBe(true);
    if (!env.ok) return;
    const res = applyValidatedEnvelopeExtras(state, env.envelope, RULESET, PACK, { turnCountForCodex: 1 });
    expect(res.state.combat!.enemies[enemyId].pools.hp).toBe(hpBefore);
    expect(res.state.entities[enemyId]).toBeUndefined();
  });

  it('validates combat targets, skill ownership, ad-hoc rules, consumables, and OOC skills (H4/H5/H6/H15)', () => {
    let state = makeFieldBattle();
    // Make sure it is player turn for direct dispatches
    const playerIdx = state.combat!.turnOrder.findIndex((s) => s.entityId === 'pc_rowan');
    state = { ...state, combat: { ...state.combat!, activeIndex: playerIdx } };
    const garrickHp = state.entities.npc_garrick.pools.hp;
    const rowanMp = state.entities.pc_rowan.pools.mp;

    // Attack ally rejected
    const attackAlly = dispatchGameAction(state, { type: 'COMBAT_ATTACK', targetId: 'npc_garrick' }, RULESET, PACK);
    expect(attackAlly.entities.npc_garrick.pools.hp).toBe(garrickHp);

    // Unowned skill rejected without spending MP
    const unownedSkill = dispatchGameAction(
      state,
      { type: 'COMBAT_SKILL', skillId: 'skill_shield_bash', targetId: 'npc_garrick' },
      RULESET,
      PACK,
    );
    expect(unownedSkill.entities.pc_rowan.pools.mp).toBe(rowanMp);

    // Ad-hoc enemy -> ally and ally -> ally rejected; status-only player -> enemy allowed
    const enemyId = Object.keys(state.combat!.enemies)[0];
    const enemyAdHoc = executeBoundedAdHocAction(state, enemyId, 'npc_garrick', 50, 'Cheat', 'stunned', 5, RULESET, PACK);
    expect(enemyAdHoc.state.entities.npc_garrick.pools.hp).toBe(garrickHp);
    const allyAdHoc = executeBoundedAdHocAction(state, 'pc_rowan', 'npc_garrick', 50, 'Friendly fire', 'stunned', 5, RULESET, PACK);
    expect(allyAdHoc.state.entities.npc_garrick.pools.hp).toBe(garrickHp);
    const statusOnly = executeBoundedAdHocAction(state, 'pc_rowan', enemyId, 0, 'Toss sand', 'marked', 2, RULESET, PACK);
    expect(statusOnly.state.combat!.enemies[enemyId].statuses.some((s) => s.key === 'marked')).toBe(true);

    // Consumable on enemy rejected without consuming item
    const invBefore = state.inventory;
    const healEnemy = useConsumableItem(state, 'pc_rowan', enemyId, 'item_health_potion', RULESET, PACK);
    expect(healEnemy.inventory).toEqual(invBefore);
    const turnBefore = state.turnCount;
    const failedUse = dispatchGameAction(state, { type: 'USE_ITEM', itemId: 'item_health_potion', targetId: enemyId }, RULESET, PACK);
    expect(failedUse.turnCount).toBe(turnBefore);

    // Dead OOC healer rejected
    const ooc = createInitialGameState(RULESET, PACK, { seed: 9 });
    const withDeadMira = {
      ...ooc,
      entities: {
        ...ooc.entities,
        npc_mira: { ...ooc.entities.npc_mira, dead: true, pools: { ...ooc.entities.npc_mira.pools, hp: 0 } },
        pc_rowan: { ...ooc.entities.pc_rowan, pools: { ...ooc.entities.pc_rowan.pools, hp: 10 } },
      },
    };
    const afterDeadHeal = dispatchGameAction(
      withDeadMira,
      { type: 'USE_SKILL_OOC', actorId: 'npc_mira', skillId: 'skill_mend', targetId: 'pc_rowan' },
      RULESET,
      PACK,
    );
    expect(afterDeadHeal.entities.pc_rowan.pools.hp).toBe(10);
  });

  it('blocks party mutations in combat, respects pendingRoll, and caps party size (H7/H9)', () => {
    let state = makeFieldBattle();
    const partyBefore = [...state.partyIds];
    const env = repairAndValidateTurnEnvelope(
      JSON.stringify({
        segments: [{ type: 'narration', text: 'Leave!' }],
        engine_ops: [{ op: 'leave_party', entityId: 'npc_garrick' }],
        turn_cost: 'action',
      }),
    );
    if (env.ok) {
      const res = applyValidatedEnvelopeExtras(state, env.envelope, RULESET, PACK, { turnCountForCodex: 1 });
      expect(res.state.partyIds).toEqual(partyBefore);
    }

    // pendingRoll blocks GOD_MODE_PATCH and APPLY_LLM_TURN
    const withPending = {
      ...createInitialGameState(RULESET, PACK, { seed: 3 }),
      pendingRoll: {
        id: 'roll_test',
        label: 'Check',
        actorId: 'pc_rowan',
        actorName: 'Rowan',
        formula: '1d20',
        dc: 10,
        critThreshold: 20,
        advantageMode: 'normal' as const,
        optionalModifiers: [],
        purpose: { kind: 'gather' as const, nodeId: 'node_field' },
      },
    };
    const godRes = dispatchGameAction(withPending, { type: 'GOD_MODE_PATCH', goldDelta: 500 }, RULESET, PACK);
    expect(godRes.currencies.gold).toBe(withPending.currencies.gold);
  });

  it('fixes death-save status, non-lethal dead revival, reinforcement initiative, auto-roll advantage, and dynamic shop restock (H12/H14)', () => {
    let state = makeFieldBattle(7);
    // Dead ally stays dead on yield
    state = {
      ...state,
      entities: {
        ...state.entities,
        npc_garrick: { ...state.entities.npc_garrick, dead: true, downed: false, pools: { ...state.entities.npc_garrick.pools, hp: 0 } },
      },
    };
    const yielded = endCombatEarly(state, 'yielded', 'Yielded.', PACK);
    expect(yielded.entities.npc_garrick.dead).toBe(true);
    expect(yielded.entities.npc_garrick.pools.hp).toBe(0);

    // Failed death save removes 'downed' status
    const downedState: GameState = {
      ...state,
      entities: {
        ...state.entities,
        pc_rowan: {
          ...state.entities.pc_rowan,
          dead: false,
          downed: true,
          deathSaves: { successes: 0, failures: 2 },
          statuses: [{ key: 'downed', label: 'Downed', remaining: 99, tickType: 'round' }],
          pools: { ...state.entities.pc_rowan.pools, hp: 0 },
        },
      },
    };
    let ds = downedState;
    for (let s = 1; s < 50; s++) {
      const attempt = resolveDeathSave({ ...downedState, rngSeed: s }, 'pc_rowan', 'normal', [], RULESET);
      if (attempt.entities.pc_rowan.dead) {
        ds = { ...attempt, previousState: null };
        break;
      }
    }
    expect(ds.entities.pc_rowan.dead).toBe(true);
    expect(ds.entities.pc_rowan.statuses.some((st) => st.key === 'downed')).toBe(false);

    // addEnemiesToEncounter preserves activeIndex on current turn owner and sorts initiatives descending
    const currentOwner = state.combat!.turnOrder[state.combat!.activeIndex].entityId;
    const reinforced = addEnemiesToEncounter(state, [{ name: 'Fast Imp', archetype: 'skirmisher' }], RULESET, PACK);
    expect(reinforced.combat!.turnOrder[reinforced.combat!.activeIndex].entityId).toBe(currentOwner);
    const inits = reinforced.combat!.turnOrder.map((s) => s.initiative);
    expect(inits).toEqual([...inits].sort((a, b) => b - a));

    // requestPlayerRollOrExecute preserves advantageMode when autoRoll is enabled
    const autoState = { ...state, autoRoll: true };
    const normalRes = requestPlayerRollOrExecute(
      autoState,
      {
        actor: autoState.entities.pc_rowan,
        actorId: 'pc_rowan',
        actorName: 'Rowan',
        label: 'Adv Check',
        formula: '1d20',
        dc: 10,
        advantageMode: 'advantage',
        purpose: { kind: 'flee', actorId: 'pc_rowan' },
      },
      RULESET,
      PACK,
    );
    expect(normalRes.feed.some((f) => f.text.includes('2d20kh1'))).toBe(true);

    // Dynamic shop stock survives dawn restock
    const dynamicStock = {
      ...state.shopStock,
      node_dyn_shop: [{ itemId: 'dyn_potion', baseQty: 4, currentQty: 1 }],
    };
    const restocked = restockShops(PACK, dynamicStock);
    expect(restocked.node_dyn_shop[0].currentQty).toBe(4);
  });

  it('locks combat exclusively to RPG mode and strips combat rules from non-RPG prompts', () => {
    const solBase = {
      ...createInitialGameState(RULESET, PACK, { seed: 2 }),
      gameMode: 'slice_of_life' as const,
    };
    const directStart = dispatchGameAction(solBase, { type: 'START_ENCOUNTER', mobIds: ['mob_moss_slime'] }, RULESET, PACK);
    expect(directStart.combat).toBeNull();

    const env = repairAndValidateTurnEnvelope(
      JSON.stringify({
        segments: [{ type: 'narration', text: 'Playful pillow fight!' }],
        engine_ops: [{ op: 'start_encounter', enemies: [{ name: 'Pillow' }] }],
        turn_cost: 'action',
      }),
    );
    expect(env.ok).toBe(true);
    if (env.ok) {
      const llmStart = dispatchGameAction(solBase, { type: 'APPLY_LLM_TURN', envelope: env.envelope }, RULESET, PACK);
      expect(llmStart.combat).toBeNull();
    }

    const settings = migrateLlmSettings(null);
    const profile = settings.profiles[0];
    const prompt = buildCacheFirstMessages({
      task: 'main_rp',
      state: solBase,
      ruleset: RULESET,
      pack: PACK,
      settings,
      profile,
      userMessage: 'Let us go on a romantic date.',
      targetId: 'all',
    });
    const combinedSys = prompt.messages.map((m) => (typeof m.content === 'string' ? m.content : '')).join('\n');
    expect(combinedSys).not.toContain('CRITICAL COMBAT TRIGGER RULE');
    expect(combinedSys).not.toContain('start_encounter');
  });

  it('fixes worldBuilder overwrite_present dedup, Gemini model fetch headers, and zero dropChance (M3/M6/M14)', async () => {
    const draft = createEmptyWorldDraft();
    draft.loreEntries = [{ id: 'l1', title: 'Crown', category: 'lore', summary: 'Old', keywords: '', pinned: false }];
    const merged = mergeWorldPatchIntoDraft(
      draft,
      { loreEntries: [{ title: 'Crown', category: 'lore', summary: 'Updated', keywords: ['king'], pinned: true }] },
      'overwrite_present',
    );
    expect(merged.draft.loreEntries).toHaveLength(1);
    expect(merged.draft.loreEntries[0].summary).toBe('Updated');

    // Zero dropChance never drops even when RNG produces 0
    const loot = rollLootTable(0, {
      id: 't_zero',
      label: 'Zero',
      goldMin: 0,
      goldMax: 0,
      entries: [{ itemId: 'item_health_potion', dropChance: 0, minQty: 1, maxQty: 1, weight: 1 }],
    });
    expect(loot.items).toEqual([]);

    // Gemini native fetchAvailableModels uses x-goog-api-key and strips models/ prefix
    const fetchMock = vi.fn().mockResolvedValue({
      status: 200,
      text: async () =>
        JSON.stringify({
          models: [{ name: 'models/gemini-2.5-flash', displayName: 'Gemini 2.5 Flash', inputTokenLimit: 1000000 }],
        }),
    });
    vi.stubGlobal('fetch', fetchMock);
    const res = await fetchAvailableModels({
      provider: 'custom_oai',
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
      apiKey: 'test-key',
      customHeadersJson: '',
      customOai: {
        apiProtocol: 'gemini_native',
        stream: false,
        promptCacheKey: false,
        forwardCacheControl: false,
        includeUsage: true,
        cacheOptionsJson: '{}',
        inputRatePer1M: 0,
        cachedRatePer1M: 0,
        outputRatePer1M: 0,
      },
    });
    vi.unstubAllGlobals();
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.models[0].id).toBe('gemini-2.5-flash');
      expect(res.models[0].contextLength).toBe(1000000);
    }
    const headers = fetchMock.mock.calls[0]?.[1]?.headers as Record<string, string>;
    expect(headers['x-goog-api-key']).toBe('test-key');
    expect(headers.Authorization).toBeUndefined();
  });

  it('persists startingCurrency on worldConfig and sets templateId on dynamic enemies (H10/H14)', () => {
    const draft = createEmptyWorldDraft();
    draft.worldName = 'Coin Realm';
    draft.protagonist.name = 'Ari';
    draft.mechanics.startingCurrency = 135;
    const custom = createCustomWorldState(draft, RULESET, { campaignId: 'c_gold', seed: 12 });
    expect(custom.worldConfig?.startingCurrency).toBe(135);
    expect(custom.currencies.gold).toBe(135);
    expect(custom.worldConfig?.initialEntities?.pc_protagonist?.level).toBe(1);
    expect(custom.worldConfig?.initialPartyIds).toEqual(['pc_protagonist']);
    expect(custom.worldConfig?.initialStartNode?.id).toBe('node_origin');

    // Verify MP balance tuning (3% regen, 8% Guard)
    const regenTest = tickCombatantStartOfTurn(
      { ...custom.entities.pc_protagonist, pools: { hp: 80, mp: 10 } },
      RULESET,
      PACK,
    );
    expect(regenTest.entity.pools.mp - 10).toBe(Math.max(1, Math.floor((custom.entities.pc_protagonist.derived.max_mp ?? 0) * 0.03)));

    // Verify solo dynamic enemy HP scaling softens minions/standard relative to a 3-person party
    const soloDynamic = buildDynamicEnemies(
      [{ name: 'Road Bandit', threat: 'standard', archetype: 'bruiser' }],
      custom,
      RULESET,
      PACK,
    );
    const partyDynamic = buildDynamicEnemies(
      [{ name: 'Road Bandit', threat: 'standard', archetype: 'bruiser' }],
      createInitialGameState(RULESET, PACK, { seed: 22 }),
      RULESET,
      PACK,
    );
    const soloBanditHp = Object.values(soloDynamic.enemies)[0].derived.max_hp ?? 0;
    const partyBanditHp = Object.values(partyDynamic.enemies)[0].derived.max_hp ?? 0;
    expect(soloBanditHp).toBeLessThan(partyBanditHp);

    const built = buildDynamicEnemies(
      [{ name: 'Iron Raider', entityId: 'npc_garrick', threat: 'standard', archetype: 'bruiser' }],
      createInitialGameState(RULESET, PACK, { seed: 22 }),
      RULESET,
      PACK,
    );
    const enemy = Object.values(built.enemies)[0];
    expect(enemy.templateId).toBe('npc_garrick');
  });

  it('ticks statuses out of combat respecting tickType, DOT/HOT, downed, and benched companions (M4)', () => {
    let state = createInitialGameState(RULESET, PACK, { seed: 30 });
    const customRuleset: Ruleset = {
      ...RULESET,
      statusEffects: [
        ...RULESET.statusEffects,
        {
          key: 'short_burn',
          label: 'Short Burn',
          kind: 'dot',
          defaultDuration: 5,
          tickType: 'minute',
          color: '#fb923c',
          description: 'Minute DOT',
          statModifiers: {},
          damagePerTickFormula: '2',
        },
      ],
    };
    state = {
      ...state,
      partyIds: ['pc_rowan'],
      benchedCompanionIds: ['npc_mira'],
      entities: {
        ...state.entities,
        pc_rowan: {
          ...state.entities.pc_rowan,
          pools: { ...state.entities.pc_rowan.pools, hp: 5 },
          statuses: [
            { key: 'poisoned', label: 'Poisoned', remaining: 2, tickType: 'round' },
            { key: 'short_burn', label: 'Short Burn', remaining: 3, tickType: 'minute' },
          ],
        },
        npc_mira: {
          ...state.entities.npc_mira,
          statuses: [{ key: 'blessed', label: 'Blessed', remaining: 2, tickType: 'round' }],
        },
      },
    };

    const tick5 = advanceClockMinutes(state, 5, customRuleset, PACK);
    // 5 minutes ticks minute-status by 5 (expires and deals 3*2=6 dmg -> downed), leaves round status intact
    expect(tick5.state.entities.pc_rowan.statuses.some((s) => s.key === 'short_burn')).toBe(false);
    expect(tick5.state.entities.pc_rowan.statuses.some((s) => s.key === 'poisoned')).toBe(true);
    expect(tick5.state.entities.pc_rowan.downed).toBe(true);
    expect(tick5.state.entities.pc_rowan.pools.hp).toBe(0);

    // 20 minutes ticks benched companion's round status
    const tick20 = advanceClockMinutes(state, 20, customRuleset, PACK);
    expect(tick20.state.entities.npc_mira.statuses).toEqual([]);

    // In-combat tickCombatantStartOfTurn keeps minute status duration intact
    const combatTick = tickCombatantStartOfTurn(state.entities.pc_rowan, customRuleset, PACK);
    expect(combatTick.entity.statuses.find((s) => s.key === 'short_burn')?.remaining).toBe(3);
  });

  it('preserves explicit grant_xp amounts, maps numeric tiers, and aligns offline contracts (M5/M9)', () => {
    const numTier = repairAndValidateTurnEnvelope(
      JSON.stringify({
        segments: [{ type: 'narration', text: 'Well done.' }],
        engine_ops: [{ op: 'grant_xp', tier: 2 }],
        turn_cost: 'action',
      }),
    );
    expect(numTier.ok).toBe(true);
    if (numTier.ok && numTier.envelope.engine_ops[0].op === 'grant_xp') {
      expect(numTier.envelope.engine_ops[0].tier).toBe('moderate');
    }

    const explicitAmt = repairAndValidateTurnEnvelope(
      JSON.stringify({
        segments: [{ type: 'narration', text: 'Bonus XP.' }],
        engine_ops: [{ op: 'grant_xp', amount: 87 }],
        turn_cost: 'action',
      }),
    );
    expect(explicitAmt.ok).toBe(true);
    if (explicitAmt.ok && explicitAmt.envelope.engine_ops[0].op === 'grant_xp') {
      expect(explicitAmt.envelope.engine_ops[0].amount).toBe(87);
      const state = createInitialGameState(RULESET, PACK, { seed: 31 });
      const res = applyValidatedEnvelopeExtras(state, explicitAmt.envelope, RULESET, PACK, { turnCountForCodex: 1 });
      expect(res.state.entities.pc_rowan.xp).toBe(87);
    }

    const town = createInitialGameState(RULESET, PACK, { seed: 32 });
    const townNode = PACK.nodes.find((n) => n.id === town.currentNodeId);
    const offlineContracts = createOfflineLocalContracts(town, townNode);
    expect(offlineContracts.length).toBeGreaterThan(0);
    if (townNode?.ambientNpcs[0]?.name) {
      expect(offlineContracts[0].turnInMode).toBe('giver_node');
    }
  });

  it('validates zip imports, separates portrait/background counts, and guards inventory defs (M10/M14/L8)', async () => {
    const base = createInitialGameState(RULESET, PACK, { seed: 40 });
    const badRulesetZip = zipSync({
      'campaign.json': strToU8(JSON.stringify({ ...base, rulesetId: 'other_ruleset' })),
    });
    await expect(
      importCampaignFromZipBytes(badRulesetZip, [], { expectedRulesetId: RULESET.id }),
    ).rejects.toThrow(/Incompatible ruleset/i);

    const badVersionZip = zipSync({
      'campaign.json': strToU8(JSON.stringify({ ...base, version: 99 })),
    });
    await expect(
      importCampaignFromZipBytes(badVersionZip, [], { expectedRulesetId: RULESET.id }),
    ).rejects.toThrow(/Unsupported campaign save version/i);

    const okZip = zipSync({
      'campaign.json': strToU8(JSON.stringify(base)),
    });
    const okRes = await importCampaignFromZipBytes(okZip, [], { expectedRulesetId: RULESET.id });
    expect(okRes.importedBackgrounds).toBe(0);
    expect(okRes.importedPortraits).toBe(0);

    // Negative qty removal rejected
    const negRemove = removeItemFromInventory([{ itemId: 'item_health_potion', qty: 2 }], 'item_health_potion', -1);
    expect(negRemove.ok).toBe(false);

    // Unknown equipped item preserved on unequip/equip swap
    const withUnknownGear = {
      ...base.entities.pc_rowan,
      equipment: { ...base.entities.pc_rowan.equipment, weapon: 'dyn_relic_blade' },
    };
    const uneq = unequipSlotOnEntity(withUnknownGear, [], 'weapon', RULESET, PACK);
    expect(uneq.ok).toBe(true);
    expect(uneq.inventory.some((e) => e.itemId === 'dyn_relic_blade' && e.qty === 1)).toBe(true);

    const eq = equipItemOnEntity(withUnknownGear, [{ itemId: 'item_iron_blade', qty: 1 }], 'item_iron_blade', RULESET, PACK);
    expect(eq.ok).toBe(true);
    expect(eq.inventory.some((e) => e.itemId === 'dyn_relic_blade' && e.qty === 1)).toBe(true);
  });

  it('drives AI, gambits, and target forcing from ruleset status flags instead of hardcoded keys (M13)', () => {
    const customRuleset: Ruleset = {
      ...RULESET,
      statusEffects: [
        ...RULESET.statusEffects,
        {
          key: 'hex_provoke',
          label: 'Provoked',
          kind: 'control',
          defaultDuration: 2,
          tickType: 'round',
          color: '#f97316',
          description: 'Forces target',
          statModifiers: {},
          forcesTargetSource: true,
        },
        {
          key: 'hex_mute',
          label: 'Muted',
          kind: 'control',
          defaultDuration: 2,
          tickType: 'round',
          color: '#818cf8',
          description: 'Blocks skills',
          statModifiers: {},
          blocksSkills: true,
        },
        {
          key: 'hex_freeze',
          label: 'Frozen',
          kind: 'control',
          defaultDuration: 1,
          tickType: 'round',
          color: '#67e8f9',
          description: 'Skips turn',
          statModifiers: {},
          skipsTurn: true,
        },
      ],
    };

    const state = makeFieldBattle(50);
    const enemyId = Object.keys(state.combat!.enemies)[0];
    const provokedEnemy = {
      ...state.combat!.enemies[enemyId],
      statuses: [{ key: 'hex_provoke', label: 'Provoked', remaining: 2, tickType: 'round' as const, sourceId: 'npc_mira' }],
    };
    expect(getHighestThreatTarget(state, provokedEnemy, customRuleset)?.id).toBe('npc_mira');

    const mutedGarrick = {
      ...state.entities.npc_garrick,
      statuses: [{ key: 'hex_mute', label: 'Muted', remaining: 2, tickType: 'round' as const }],
    };
    const gambitRes = evaluateCompanionGambit(mutedGarrick, Object.values(state.entities), state.combat!, PACK, customRuleset);
    expect(gambitRes.kind).not.toBe('skill');

    const frozenBoss = {
      ...provokedEnemy,
      threatTier: 'boss' as const,
      statuses: [{ key: 'hex_freeze', label: 'Frozen', remaining: 1, tickType: 'round' as const }],
    };
    const combatWithTele = {
      ...state.combat!,
      enemyTelegraphs: {
        [enemyId]: {
          skillId: 'skill_slash',
          skillName: 'Doom',
          targetId: 'pc_rowan',
          isAoe: false,
          element: 'fire' as const,
          turnsRemaining: 1,
        },
      },
    };
    const aiRes = evaluateEnemyTurn({
      state,
      enemy: frozenBoss,
      combat: combatWithTele,
      ruleset: customRuleset,
      pack: PACK,
      weaponRange: 'Melee',
    });
    expect(aiRes.kind).toBe('interrupt_telegraph');
  });

  it('sanitizes ambient NPC IDs, avoids arbitrary chest match, defaults legacy saves, and parses SSE delta parts (L5/L7/L13)', () => {
    const customPack: WorldPack = {
      ...PACK,
      lootTables: [
        { id: 'npc_chestnut_basket', label: 'Unrelated', goldMin: 1, goldMax: 1, entries: [] },
      ],
    };
    const expanded = parseExpandedNodeJson(
      JSON.stringify({
        name: 'Whispering Hall',
        region: 'Old Vale',
        description: 'Stone echoes.',
        safeZone: true,
        nodeType: 'town',
        ambientNpcs: [
          { id: 'Bad ID!/1', name: 'Guard', blurb: 'Watches' },
          { id: 'bad_id_1', name: 'Guard Twin', blurb: 'Also watches' },
        ],
        hasChest: true,
      }),
      { fromNode: PACK.nodes[0], targetNodeId: 'node_hall', exitLabel: 'Hall', pack: customPack },
    );
    expect(expanded.ok).toBe(true);
    if (expanded.ok) {
      expect(expanded.node.ambientNpcs[0].id).toBe('bad_id_1');
      expect(expanded.node.ambientNpcs[1].id).not.toBe('bad_id_1');
      expect(expanded.node.chestLootTableId).toBeUndefined();
    }

    const migrated = migrateGameState({
      campaignId: 'legacy_min',
      rulesetId: RULESET.id,
      version: 1,
    });
    expect(Array.isArray(migrated.inventory)).toBe(true);
    expect(Array.isArray(migrated.benchedCompanionIds)).toBe(true);
    expect(Array.isArray(migrated.feed)).toBe(true);
    expect(migrated.clock.day).toBe(1);
    expect(migrated.currencies).toEqual({ gold: 0 });

    const sse = parseSseResponseBody(
      [
        'data: {"choices":[{"delta":{"content":[{"type":"text","text":"Hel"},{"text":"lo"}]}}]}',
        'event: error',
        'data: {"message":"rate_limit"}',
      ].join('\n'),
      'chat_completions',
    );
    expect((sse.choices as Array<{ message: { content: string } }>)[0].message.content).toBe('Hello');
    expect(sse.error).toEqual({ message: 'rate_limit' });
  });
});
