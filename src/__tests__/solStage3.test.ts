import { describe, expect, it } from 'vitest';
import rawRuleset from '../data/mmorpg-ruleset.json';
import { createSandboxWorldPack } from '../data/sandboxWorld';
import { SYSTEM_TOWN_ID } from '../data/solPhonePings';
import { buildHarborlightWorldState } from '../data/solTemplates';
import {
  appendPhoneMessage,
  createInitialPhoneState,
  dispatchGameAction,
  getUnreadThreadCount,
  getUpcomingCalendarDays,
  MAX_DAILY_NPC_PINGS,
  MAX_THREAD_MESSAGES,
  runPhoneTriggers,
} from '../engine';
import { GameState } from '../types/game';
import { RulesetSchema } from '../types/ruleset';

const ruleset = RulesetSchema.parse(rawRuleset);

function makeSolState(seed = 42) {
  const state = buildHarborlightWorldState({
    campaignId: 'test_sol_s3',
    seed,
    protagonistName: 'Alex',
    protagonistAge: 24,
  });
  const pack = createSandboxWorldPack(state);
  return { state, pack };
}

describe('Slice of Life — Stage 3 (In-Game Phone)', () => {
  it('opens phone cleanly at 0 slots / 0 Energy and sends Day 1 system welcome alert', () => {
    const { state: start, pack } = makeSolState();
    const afterOpen = dispatchGameAction(start, { type: 'SOL_OPEN_PHONE' }, ruleset, pack);

    expect(afterOpen.lifeSim!.slot).toBe(start.lifeSim!.slot);
    expect(afterOpen.lifeSim!.energy).toBe(start.lifeSim!.energy);
    expect(afterOpen.lifeSim!.phone?.threads[SYSTEM_TOWN_ID]).toBeDefined();
    expect(getUnreadThreadCount(afterOpen.lifeSim!.phone)).toBe(1);

    const read = dispatchGameAction(
      afterOpen,
      { type: 'SOL_MARK_THREAD_READ', entityId: SYSTEM_TOWN_ID },
      ruleset,
      pack,
    );
    expect(getUnreadThreadCount(read.lifeSim!.phone)).toBe(0);
  });

  it('caps daily NPC pings at <= 2/day even when all 4 NPCs are eligible', () => {
    const { state: base } = makeSolState();
    const nextEntities = { ...base.entities };
    for (const id of ['sol_mika', 'sol_ren', 'sol_noa', 'sol_devon']) {
      nextEntities[id] = {
        ...nextEntities[id],
        relationship: {
          ...nextEntities[id].relationship!,
          met: true,
          tier: 1,
          bond: 120,
          status: 'acquaintance',
        },
      };
    }
    const state = { ...base, entities: nextEntities };

    const triggered = runPhoneTriggers(state);
    expect(triggered.lifeSim!.phone!.dailyNpcPingCount).toBe(MAX_DAILY_NPC_PINGS);
    const npcThreadCount = Object.keys(triggered.lifeSim!.phone!.threads).filter(
      (k) => k !== SYSTEM_TOWN_ID,
    ).length;
    expect(npcThreadCount).toBe(MAX_DAILY_NPC_PINGS);

    // Calling triggers again the same day does NOT exceed the cap
    const secondPass = runPhoneTriggers(triggered);
    expect(secondPass.lifeSim!.phone!.dailyNpcPingCount).toBe(MAX_DAILY_NPC_PINGS);
  });

  it('enforces back-to-back casual ping cooldown per NPC', () => {
    const { state: base } = makeSolState();
    const state = {
      ...base,
      lifeSim: {
        ...base.lifeSim!,
        day: 5,
        weather: 'rainy' as const,
        phone: {
          ...createInitialPhoneState(),
          lastPingDay: 4,
          lastPingByEntity: { sol_mika: 4 },
          sentPingIds: ['mika_tier1_hi', 'sys_welcome_day1'],
        },
      },
      entities: {
        ...base.entities,
        sol_mika: {
          ...base.entities.sol_mika,
          relationship: {
            ...base.entities.sol_mika.relationship!,
            met: true,
            tier: 1 as const,
            bond: 120,
            status: 'acquaintance' as const,
          },
        },
      },
    };

    const nextDay = runPhoneTriggers(state);
    expect(nextDay.lifeSim!.phone!.threads.sol_mika).toBeUndefined();

    // After 2 days elapsed (day 6 vs last ping day 4), casual weather ping is eligible
    const day6 = runPhoneTriggers({
      ...state,
      lifeSim: { ...state.lifeSim!, day: 6 },
    });
    expect(day6.lifeSim!.phone!.threads.sol_mika).toBeDefined();
  });

  it('prunes each thread cleanly to the latest 35 messages', () => {
    let phone = createInitialPhoneState();
    for (let i = 1; i <= 50; i += 1) {
      phone = appendPhoneMessage(phone, 'sol_mika', {
        id: `m_${i}`,
        sender: i % 2 === 0 ? 'player' : 'npc',
        text: `Message ${i}`,
        day: 1,
        slot: 'morning',
        timestampLabel: 'Mon 08:00',
      });
    }
    const msgs = phone.threads.sol_mika.messages;
    expect(msgs).toHaveLength(MAX_THREAD_MESSAGES);
    expect(msgs[0].id).toBe('m_16');
    expect(msgs[msgs.length - 1].id).toBe('m_50');
  });

  it('applies deterministic quick-reply effects (bond, mood, reveal_hint, schedule_invite) at 0 slots / 0 Energy', () => {
    const { state: base, pack } = makeSolState();
    const state = {
      ...base,
      entities: {
        ...base.entities,
        sol_mika: {
          ...base.entities.sol_mika,
          relationship: {
            ...base.entities.sol_mika.relationship!,
            met: true,
            tier: 2 as const,
            bond: 260,
            status: 'friend' as const,
          },
        },
      },
      lifeSim: {
        ...base.lifeSim!,
        mood: 60,
        phone: {
          ...createInitialPhoneState(),
          sentPingIds: ['sys_welcome_day1', 'mika_tier1_hi'],
        },
      },
    };

    const withPing: GameState = { ...runPhoneTriggers(state), previousState: null };
    const mikaThread = withPing.lifeSim!.phone!.threads.sol_mika;
    expect(mikaThread).toBeDefined();
    const inviteMsg = mikaThread.messages.find((m) => m.choices?.some((c) => c.id === 'mika_inv_yes'));
    expect(inviteMsg).toBeDefined();

    const replied = dispatchGameAction(
      withPing,
      {
        type: 'SOL_REPLY_PHONE_CHOICE',
        entityId: 'sol_mika',
        messageId: inviteMsg!.id,
        choiceId: 'mika_inv_yes',
      },
      ruleset,
      pack,
    );

    expect(replied.lifeSim!.slot).toBe(withPing.lifeSim!.slot);
    expect(replied.lifeSim!.energy).toBe(withPing.lifeSim!.energy);
    expect(replied.entities.sol_mika.relationship!.bond).toBe(275);
    expect(replied.entities.sol_mika.relationship!.discoveredTags).toContain('favoriteDateSpot:hl_pier');
    expect(replied.lifeSim!.scheduledDates).toHaveLength(1);
    expect(replied.lifeSim!.scheduledDates![0]).toMatchObject({
      entityId: 'sol_mika',
      venueNodeId: 'hl_pier',
      day: 2,
      slot: 'evening',
      kind: 'hangout',
      status: 'scheduled',
    });
    expect(getUnreadThreadCount(replied.lifeSim!.phone)).toBe(0);

    // Calendar 7-day summary includes scheduled date and Sunday rent due
    const calendar = getUpcomingCalendarDays(replied, 7);
    expect(calendar).toHaveLength(7);
    expect(calendar.find((d) => d.day === 2)?.dates).toHaveLength(1);
    expect(calendar.find((d) => d.weekday === 'Sun')?.rentDue).toBe(true);
  });

  it('fires phone triggers on slot advance / sleep rollover and ignores Phone actions in RPG mode', () => {
    const { state: start, pack } = makeSolState();
    const advanced = dispatchGameAction(
      start,
      { type: 'SOL_PASS_SLOT', mode: 'advance' },
      ruleset,
      pack,
    );
    expect(advanced.lifeSim!.phone?.threads[SYSTEM_TOWN_ID]).toBeDefined();

    const rpg: GameState = { ...start, gameMode: 'rpg', lifeSim: undefined };
    expect(dispatchGameAction(rpg, { type: 'SOL_OPEN_PHONE' }, ruleset, pack)).toBe(rpg);
    expect(
      dispatchGameAction(rpg, { type: 'SOL_MARK_THREAD_READ', entityId: SYSTEM_TOWN_ID }, ruleset, pack),
    ).toBe(rpg);
    expect(
      dispatchGameAction(
        rpg,
        { type: 'SOL_REPLY_PHONE_CHOICE', entityId: 'sol_mika', messageId: 'x', choiceId: 'y' },
        ruleset,
        pack,
      ),
    ).toBe(rpg);
  });
});
