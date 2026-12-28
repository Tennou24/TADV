import { HARBORLIGHT_PHONE_PINGS, PhonePingTemplate, SYSTEM_TOWN_ID } from '../data/solPhonePings';
import { Entity, GameStateSnapshot } from '../types/game';
import {
  LifeSimState,
  PhoneChoice,
  PhoneMessage,
  PhoneState,
  PhoneThread,
  ScheduledDateEntry,
  Season,
  TimeSlot,
} from '../types/lifeSim';
import { computeCondition, getSeasonForDay, getWeekdayForDay, isWeekendDay, SEASON_LABELS, SLOT_META } from './lifeClock';
import { applyBondDelta, createInitialRelationship, isNpcBirthday } from './relationships';

export const MAX_THREAD_MESSAGES = 35;
export const MAX_DAILY_NPC_PINGS = 2;
export const CASUAL_PING_COOLDOWN_DAYS = 2;

export function createInitialPhoneState(): PhoneState {
  return {
    threads: {},
    dailyNpcPingCount: 0,
    lastPingDay: 0,
    lastPingByEntity: {},
    sentPingIds: [],
  };
}

export function ensurePhoneState(life: LifeSimState): PhoneState {
  if (!life.phone) return createInitialPhoneState();
  return {
    threads: life.phone.threads ?? {},
    dailyNpcPingCount: life.phone.dailyNpcPingCount ?? 0,
    lastPingDay: life.phone.lastPingDay ?? 0,
    lastPingByEntity: life.phone.lastPingByEntity ?? {},
    sentPingIds: life.phone.sentPingIds ?? [],
  };
}

export function pruneThreadMessages(messages: PhoneMessage[]): PhoneMessage[] {
  if (messages.length <= MAX_THREAD_MESSAGES) return messages;
  return messages.slice(messages.length - MAX_THREAD_MESSAGES);
}

export function formatPhoneTimestamp(life: Pick<LifeSimState, 'weekday' | 'slot'>): string {
  return `${life.weekday} ${SLOT_META[life.slot].timeText}`;
}

export function getUnreadThreadCount(phone?: PhoneState): number {
  if (!phone) return 0;
  return Object.values(phone.threads).filter((t) => t.unread && !t.muted).length;
}

export function appendPhoneMessage(
  phone: PhoneState,
  entityId: string,
  message: PhoneMessage,
  options: { markUnread?: boolean } = {},
): PhoneState {
  const existing: PhoneThread = phone.threads[entityId] ?? {
    entityId,
    unread: false,
    lastActivityDay: message.day,
    lastActivitySlot: message.slot,
    messages: [],
  };
  const nextMessages = pruneThreadMessages([...existing.messages, message]);
  return {
    ...phone,
    threads: {
      ...phone.threads,
      [entityId]: {
        ...existing,
        unread: options.markUnread ?? existing.unread,
        lastActivityDay: message.day,
        lastActivitySlot: message.slot,
        messages: nextMessages,
      },
    },
  };
}

export function markThreadRead(phone: PhoneState, entityId: string): PhoneState {
  const existing = phone.threads[entityId];
  if (!existing || !existing.unread) return phone;
  return {
    ...phone,
    threads: {
      ...phone.threads,
      [entityId]: {
        ...existing,
        unread: false,
      },
    },
  };
}

function makeMessageId(prefix: string, day: number, slot: TimeSlot, count: number): string {
  return `${prefix}_d${day}_${slot}_${count}`;
}

function canReceiveCasualPing(phone: PhoneState, entityId: string, day: number): boolean {
  const lastDay = phone.lastPingByEntity[entityId];
  if (lastDay === undefined) return true;
  return day - lastDay >= CASUAL_PING_COOLDOWN_DAYS;
}

function pingMatchesState(
  ping: PhonePingTemplate,
  state: GameStateSnapshot,
  phone: PhoneState,
): boolean {
  const life = state.lifeSim;
  if (!life) return false;
  if ((phone.sentPingIds ?? []).includes(ping.id)) return false;
  if (ping.exactDay !== undefined && life.day !== ping.exactDay) return false;
  if (ping.weather && life.weather !== ping.weather) return false;
  if (ping.weekendOnly && !isWeekendDay(life.day)) return false;
  if (ping.sundayOnly && life.weekday !== 'Sun') return false;
  if (ping.slot && life.slot !== ping.slot) return false;

  if (ping.entityId === SYSTEM_TOWN_ID) return true;

  const npc = state.entities[ping.entityId];
  if (!npc || npc.isPlayer || npc.relationship?.archived) return false;
  const rel = npc.relationship;
  if (ping.requireMet !== false && !rel?.met) return false;
  const minTier = ping.minTier ?? 1;
  if ((rel?.tier ?? 0) < minTier) return false;
  if (ping.birthdayOnly && !isNpcBirthday(npc, life)) return false;
  return true;
}

/**
 * Deterministic Phone trigger hook wired strictly into slot advance / sleep rollover.
 * - System town notices (welcome, Sunday rent, birthday morning reminder) bypass NPC spam cap.
 * - NPC pings are hard-capped at <= 2 per in-game day, with casual back-to-back-day cooldown.
 */
export function runPhoneTriggers(
  state: GameStateSnapshot,
  options: {
    templates?: PhonePingTemplate[];
    forceWelcome?: boolean;
  } = {},
): GameStateSnapshot {
  const life = state.lifeSim;
  if (!life) return state;
  const isHarborlight = life.config.templateId === 'harborlight';
  const templates = options.templates ?? (isHarborlight ? HARBORLIGHT_PHONE_PINGS : []);
  let phone = ensurePhoneState(life);
  let seq = Date.now() % 100000;

  if (phone.lastPingDay !== life.day) {
    phone = {
      ...phone,
      dailyNpcPingCount: 0,
      lastPingDay: life.day,
    };
  }

  const sentIds = new Set(phone.sentPingIds ?? []);
  const timestampLabel = formatPhoneTimestamp(life);

  const pushSystem = (id: string, text: string) => {
    if (sentIds.has(id)) return;
    seq += 1;
    phone = appendPhoneMessage(
      phone,
      SYSTEM_TOWN_ID,
      {
        id: makeMessageId('sys', life.day, life.slot, seq),
        sender: 'system',
        text,
        day: life.day,
        slot: life.slot,
        timestampLabel,
      },
      { markUnread: true },
    );
    sentIds.add(id);
  };

  // System reminders (welcome on Day 1, Sunday rent alert, NPC birthday alerts)
  if (options.forceWelcome || life.day === 1) {
    const welcome = templates.find((t) => t.id === 'sys_welcome_day1');
    if (welcome) {
      pushSystem(welcome.id, welcome.text);
    } else if (!isHarborlight) {
      pushSystem(
        'sys_welcome_day1',
        `Welcome to ${state.campaignName}! Walk between venues freely (0 slots), build bonds, and check your phone for plans.`,
      );
    }
  }

  if (life.config.rentEnabled && life.weekday === 'Sun' && life.slot === 'morning') {
    const rent = life.rent;
    const week = Math.floor((Math.max(1, life.day) - 1) / 7) + 1;
    const due = (rent?.lastPaidWeek ?? 0) >= week
      ? rent?.overdueAmount ?? 0
      : (rent?.overdueAmount ?? 0) + life.config.weeklyRent;
    if (due > 0) {
      pushSystem(
        `sys_rent_d${life.day}`,
        `Rent Reminder: ${due}¢ is due tonight (Sunday). You currently have ${state.currencies.gold ?? 0}¢.`,
      );
    }
  }

  if (life.slot === 'morning') {
    for (const npc of Object.values(state.entities)) {
      if (npc.isPlayer || npc.relationship?.archived) continue;
      if (isNpcBirthday(npc, life)) {
        pushSystem(
          `sys_bday_${npc.id}_d${life.day}`,
          `Birthday today: ${npc.name}! Positive gifts earn ×3 Bond all day.`,
        );
      }
    }
  }

  // Evaluate NPC pings with priority: tier_up / invite / birthday > weather / weekend / casual
  const priorityOrder: Record<PhonePingTemplate['category'], number> = {
    tier_up: 0,
    birthday: 1,
    invite: 2,
    weather: 3,
    weekend: 4,
    casual: 5,
    system: 9,
  };

  const candidates = templates
    .filter((t) => t.entityId !== SYSTEM_TOWN_ID && pingMatchesState(t, state, phone))
    .sort((a, b) => priorityOrder[a.category] - priorityOrder[b.category]);

  let nextNpcPingCount = phone.dailyNpcPingCount;
  const nextLastByEntity = { ...phone.lastPingByEntity };

  for (const ping of candidates) {
    if (nextNpcPingCount >= MAX_DAILY_NPC_PINGS) break;
    if (sentIds.has(ping.id)) continue;

    const isCasual = ping.category === 'casual' || ping.category === 'weather' || ping.category === 'weekend';
    if (isCasual && !canReceiveCasualPing({ ...phone, lastPingByEntity: nextLastByEntity }, ping.entityId, life.day)) {
      continue;
    }

    // Avoid sending two pings from the exact same NPC on the same day unless no other option exists
    if (nextLastByEntity[ping.entityId] === life.day) {
      continue;
    }

    seq += 1;
    phone = appendPhoneMessage(
      phone,
      ping.entityId,
      {
        id: makeMessageId('ping', life.day, life.slot, seq),
        sender: 'npc',
        text: ping.text,
        day: life.day,
        slot: life.slot,
        timestampLabel,
        choices: ping.choices ? structuredClone(ping.choices) : undefined,
        answered: false,
      },
      { markUnread: true },
    );
    sentIds.add(ping.id);
    nextNpcPingCount += 1;
    nextLastByEntity[ping.entityId] = life.day;
  }

  phone = {
    ...phone,
    dailyNpcPingCount: nextNpcPingCount,
    lastPingDay: life.day,
    lastPingByEntity: nextLastByEntity,
    sentPingIds: Array.from(sentIds),
  };

  return {
    ...state,
    lifeSim: {
      ...life,
      phone,
    },
  };
}

export interface ApplyPhoneChoiceResult {
  ok: boolean;
  state: GameStateSnapshot;
  summary: string;
  bondDelta: number;
  moodDelta: number;
  scheduledEntry?: ScheduledDateEntry;
}

export function applyPhoneChoice(
  state: GameStateSnapshot,
  entityId: string,
  messageId: string,
  choiceId: string,
): ApplyPhoneChoiceResult {
  const life = state.lifeSim;
  if (!life) {
    return { ok: false, state, summary: 'No Slice of Life state.', bondDelta: 0, moodDelta: 0 };
  }
  const phone = ensurePhoneState(life);
  const thread = phone.threads[entityId];
  if (!thread) {
    return { ok: false, state, summary: 'Thread not found.', bondDelta: 0, moodDelta: 0 };
  }
  const msgIdx = thread.messages.findIndex((m) => m.id === messageId);
  if (msgIdx === -1) {
    return { ok: false, state, summary: 'Message not found.', bondDelta: 0, moodDelta: 0 };
  }
  const msg = thread.messages[msgIdx];
  if (msg.answered) {
    return { ok: false, state, summary: 'Already replied to that message.', bondDelta: 0, moodDelta: 0 };
  }
  const choice: PhoneChoice | undefined = msg.choices?.find((c) => c.id === choiceId);
  if (!choice) {
    return { ok: false, state, summary: 'Choice not found.', bondDelta: 0, moodDelta: 0 };
  }

  const ts = formatPhoneTimestamp(life);
  const updatedMessages = thread.messages.map((m, idx) =>
    idx === msgIdx ? { ...m, answered: true } : m,
  );
  const baseSeq = (Date.now() % 100000) + state.nextIdCounter;
  updatedMessages.push({
    id: makeMessageId('pl', life.day, life.slot, baseSeq),
    sender: 'player',
    text: choice.label,
    day: life.day,
    slot: life.slot,
    timestampLabel: ts,
  });
  updatedMessages.push({
    id: makeMessageId('rep', life.day, life.slot, baseSeq + 1),
    sender: 'npc',
    text: choice.npcFollowUp,
    day: life.day,
    slot: life.slot,
    timestampLabel: ts,
  });

  const nextPhone: PhoneState = {
    ...phone,
    threads: {
      ...phone.threads,
      [entityId]: {
        ...thread,
        unread: false,
        lastActivityDay: life.day,
        lastActivitySlot: life.slot,
        messages: pruneThreadMessages(updatedMessages),
      },
    },
  };

  let nextLife: LifeSimState = {
    ...life,
    phone: nextPhone,
  };
  let nextEntities = { ...state.entities };
  let nextFlags = [...state.dialogueFlags];
  let nextScheduled = [...(nextLife.scheduledDates ?? [])];
  let nextCounter = state.nextIdCounter;
  let bondDelta = 0;
  let moodDelta = 0;
  let scheduledEntry: ScheduledDateEntry | undefined;
  const npc: Entity | undefined = nextEntities[entityId];

  for (const effect of choice.effects ?? []) {
    if (effect.type === 'bond' && npc && !npc.isPlayer) {
      const curEnt = nextEntities[entityId];
      const rel = curEnt.relationship ?? createInitialRelationship({ met: true });
      const res = applyBondDelta(rel, effect.delta, {
        pace: nextLife.config.bondPace,
        currentDay: nextLife.day,
      });
      bondDelta += res.appliedDelta;
      nextEntities[entityId] = {
        ...curEnt,
        relationship: res.relationship,
      };
    } else if (effect.type === 'mood') {
      moodDelta += effect.delta;
      const mood = Math.max(0, Math.min(100, Math.round(nextLife.mood + effect.delta)));
      nextLife = {
        ...nextLife,
        mood,
        condition: computeCondition(mood, nextLife.energy, nextLife.lateNightFatigue),
      };
    } else if (effect.type === 'set_flag') {
      const flag = effect.flag.trim();
      if (flag && !flag.startsWith('sys_') && !nextFlags.includes(flag)) {
        nextFlags.push(flag);
      }
    } else if (effect.type === 'reveal_hint' && npc && !npc.isPlayer) {
      const curEnt = nextEntities[entityId];
      const rel = curEnt.relationship ?? createInitialRelationship({ met: true });
      const nextMatrix = { ...(rel.discoveredMatrix ?? {}) };
      const nextTags = new Set(rel.discoveredTags ?? []);
      if (effect.value) {
        if (effect.field === 'lovedTag') {
          nextMatrix[effect.value.toLowerCase()] = 'loved';
          nextTags.add(effect.value.toLowerCase());
        } else if (effect.field === 'likedTag') {
          nextMatrix[effect.value.toLowerCase()] = 'liked';
          nextTags.add(effect.value.toLowerCase());
        } else if (effect.field === 'dislikedTag') {
          nextMatrix[effect.value.toLowerCase()] = 'disliked';
          nextTags.add(effect.value.toLowerCase());
        } else {
          nextTags.add(`${effect.field}:${effect.value}`);
        }
      }
      nextEntities[entityId] = {
        ...curEnt,
        relationship: {
          ...rel,
          discoveredMatrix: nextMatrix,
          discoveredTags: Array.from(nextTags),
        },
      };
    } else if (effect.type === 'schedule_invite' && npc && !npc.isPlayer) {
      const curEnt = nextEntities[entityId];
      const targetDay = nextLife.day + Math.max(0, Math.round(effect.dayOffset));
      const isPast = targetDay < nextLife.day;
      const blocked = curEnt.relationship?.status === 'tense' || curEnt.relationship?.archived || isPast;
      if (!blocked) {
        const entry: ScheduledDateEntry = {
          id: `date_${nextCounter++}`,
          entityId,
          venueNodeId: effect.venueNodeId,
          day: targetDay,
          slot: effect.slot,
          kind: effect.kind,
          status: 'scheduled',
          source: 'phone',
        };
        nextScheduled.push(entry);
        scheduledEntry = entry;
      }
    } else if (effect.type === 'start_errand') {
      const flag = `errand_ping:${effect.errandId}`;
      if (!nextFlags.includes(flag)) nextFlags.push(flag);
    }
  }

  nextLife = {
    ...nextLife,
    scheduledDates: nextScheduled,
  };

  const summaryParts = [`Replied to ${npc?.name ?? entityId}.`];
  if (bondDelta) summaryParts.push(`${bondDelta >= 0 ? '+' : ''}${bondDelta} Bond`);
  if (moodDelta) summaryParts.push(`${moodDelta >= 0 ? '+' : ''}${moodDelta} Mood`);
  if (scheduledEntry) summaryParts.push(`Scheduled ${scheduledEntry.kind} (Day ${scheduledEntry.day} ${SLOT_META[scheduledEntry.slot].label})`);

  return {
    ok: true,
    state: {
      ...state,
      lifeSim: nextLife,
      entities: nextEntities,
      dialogueFlags: nextFlags,
      nextIdCounter: nextCounter,
    },
    summary: summaryParts.join(' · '),
    bondDelta,
    moodDelta,
    scheduledEntry,
  };
}

export interface UpcomingCalendarDay {
  day: number;
  weekday: string;
  season: Season;
  dayOfSeason: number;
  isToday: boolean;
  rentDue: boolean;
  birthdays: { id: string; name: string }[];
  dates: ScheduledDateEntry[];
}

export function getUpcomingCalendarDays(
  state: GameStateSnapshot,
  count = 7,
): UpcomingCalendarDay[] {
  const life = state.lifeSim;
  if (!life) return [];
  const days: UpcomingCalendarDay[] = [];
  for (let offset = 0; offset < count; offset += 1) {
    const day = life.day + offset;
    const weekday = getWeekdayForDay(day);
    const { season, dayOfSeason } = getSeasonForDay(day, life.config.seasonLength);
    const birthdays = Object.values(state.entities)
      .filter(
        (e) =>
          !e.isPlayer &&
          !e.relationship?.archived &&
          e.lifeProfile?.birthday?.season === season &&
          e.lifeProfile?.birthday?.day === dayOfSeason,
      )
      .map((e) => ({ id: e.id, name: e.name }));
    const dates = (life.scheduledDates ?? []).filter(
      (entry) => entry.day === day && entry.status === 'scheduled',
    );
    days.push({
      day,
      weekday,
      season,
      dayOfSeason,
      isToday: offset === 0,
      rentDue: life.config.rentEnabled && weekday === 'Sun',
      birthdays,
      dates,
    });
  }
  return days;
}

export function formatCalendarDayHeader(d: UpcomingCalendarDay): string {
  return `${d.weekday} · ${SEASON_LABELS[d.season]} ${d.dayOfSeason}`;
}
