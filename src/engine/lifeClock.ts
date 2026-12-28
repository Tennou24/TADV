import { GameStateSnapshot, WorldPack } from '../types/game';
import {
  ConditionTier,
  LifeSimConfig,
  LifeSimState,
  LifeStatKey,
  LifeStatsState,
  Season,
  TimeSlot,
  Weather,
  Weekday,
} from '../types/lifeSim';
import { Ruleset } from '../types/ruleset';
import { advanceClockMinutes } from './clock';

export const TIME_SLOTS: readonly TimeSlot[] = ['morning', 'afternoon', 'evening', 'night'];

export const SLOT_META: Record<
  TimeSlot,
  { label: string; shortLabel: string; hour: number; minute: number; timeText: string }
> = {
  morning: { label: 'Morning', shortLabel: 'AM', hour: 8, minute: 0, timeText: '08:00' },
  afternoon: { label: 'Afternoon', shortLabel: 'PM', hour: 13, minute: 0, timeText: '13:00' },
  evening: { label: 'Evening', shortLabel: 'Eve', hour: 18, minute: 0, timeText: '18:00' },
  night: { label: 'Night', shortLabel: 'Ngt', hour: 21, minute: 30, timeText: '21:30' },
};

export const WEEKDAYS: readonly Weekday[] = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export const SEASONS: readonly Season[] = ['spring', 'summer', 'autumn', 'winter'];

export const SEASON_LABELS: Record<Season, string> = {
  spring: 'Spring',
  summer: 'Summer',
  autumn: 'Autumn',
  winter: 'Winter',
};

export const WEATHER_LABELS: Record<Weather, string> = {
  sunny: 'Sunny',
  cloudy: 'Cloudy',
  rainy: 'Rainy',
  windy: 'Windy',
  snow: 'Snow',
};

export const CONDITION_META: Record<ConditionTier, { label: string; hint: string }> = {
  slump: { label: 'Slump', hint: 'Take a break or sleep early.' },
  normal: { label: 'Normal', hint: 'Steady pace today.' },
  good: { label: 'Good', hint: 'Clear-headed and rested.' },
  peak: { label: 'Peak', hint: 'Firing on all cylinders.' },
};

export const DEFAULT_SOL_CONFIG: LifeSimConfig = {
  templateId: 'harborlight',
  seasonLength: 14,
  rentEnabled: true,
  weeklyRent: 140,
  pairingMode: 'everyone_open',
  relationshipModel: 'monogamous',
  bondPace: 'balanced',
  speechLanguage: 'english',
  longVowelStyle: 'macron',
  keepHonorifics: true,
  contentMode: 'standard',
  themePref: 'auto',
};

export const LIFE_STAT_KEYS: readonly LifeStatKey[] = [
  'charm',
  'wit',
  'craft',
  'fitness',
  'empathy',
];

export const DEFAULT_LIFE_STATS: LifeStatsState = {
  charm: { level: 1, xp: 0 },
  wit: { level: 1, xp: 0 },
  craft: { level: 1, xp: 0 },
  fitness: { level: 1, xp: 0 },
  empathy: { level: 1, xp: 0 },
};

export function getSlotStartTime(slot: TimeSlot): { hour: number; minute: number; label: string } {
  const meta = SLOT_META[slot];
  return { hour: meta.hour, minute: meta.minute, label: meta.timeText };
}

export function getWeekdayForDay(day: number): Weekday {
  const safeDay = Math.max(1, Math.floor(day));
  return WEEKDAYS[(safeDay - 1) % 7];
}

export function isWeekendDay(day: number): boolean {
  const wd = getWeekdayForDay(day);
  return wd === 'Sat' || wd === 'Sun';
}

export function getSeasonForDay(
  day: number,
  seasonLength: 14 | 28,
): { season: Season; dayOfSeason: number } {
  const zeroIndexed = Math.max(0, Math.floor(day) - 1);
  const seasonIdx = Math.floor(zeroIndexed / seasonLength) % SEASONS.length;
  const dayOfSeason = (zeroIndexed % seasonLength) + 1;
  return {
    season: SEASONS[seasonIdx],
    dayOfSeason,
  };
}

/** Deterministic integer hash mixing rngSeed and day so weather never shifts on reload. */
function hashSeedDay(rngSeed: number, day: number): number {
  let x = (Math.floor(rngSeed) ^ Math.imul(Math.floor(day), 0x9e3779b1)) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b) >>> 0;
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35) >>> 0;
  return (x ^ (x >>> 16)) >>> 0;
}

const SEASON_WEATHER_WEIGHTS: Record<Season, { weather: Weather; weight: number }[]> = {
  spring: [
    { weather: 'sunny', weight: 38 },
    { weather: 'cloudy', weight: 25 },
    { weather: 'rainy', weight: 25 },
    { weather: 'windy', weight: 12 },
  ],
  summer: [
    { weather: 'sunny', weight: 58 },
    { weather: 'cloudy', weight: 17 },
    { weather: 'rainy', weight: 15 },
    { weather: 'windy', weight: 10 },
  ],
  autumn: [
    { weather: 'sunny', weight: 30 },
    { weather: 'cloudy', weight: 26 },
    { weather: 'windy', weight: 22 },
    { weather: 'rainy', weight: 22 },
  ],
  winter: [
    { weather: 'cloudy', weight: 32 },
    { weather: 'snow', weight: 28 },
    { weather: 'sunny', weight: 24 },
    { weather: 'windy', weight: 16 },
  ],
};

export function computeWeather(rngSeed: number, day: number, season: Season): Weather {
  const table = SEASON_WEATHER_WEIGHTS[season];
  const totalWeight = table.reduce((sum, entry) => sum + entry.weight, 0);
  let pick = hashSeedDay(rngSeed, day) % totalWeight;
  for (const entry of table) {
    if (pick < entry.weight) return entry.weather;
    pick -= entry.weight;
  }
  return 'sunny';
}

export function computeCondition(
  mood: number,
  energy: number,
  lateNightFatigue = false,
): ConditionTier {
  const clampedMood = Math.max(0, Math.min(100, mood));
  const clampedEnergy = Math.max(0, Math.min(100, energy));
  const score = clampedMood * 0.7 + clampedEnergy * 0.3 - (lateNightFatigue ? 10 : 0);
  if (score >= 83) return 'peak';
  if (score >= 60) return 'good';
  if (score >= 30) return 'normal';
  return 'slump';
}

function clamp100(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

export function createInitialLifeSimState(
  config: Partial<LifeSimConfig> | undefined,
  rngSeed: number,
  overrides: Partial<Pick<LifeSimState, 'day' | 'slot' | 'energy' | 'mood' | 'stats'>> = {},
): LifeSimState {
  const mergedConfig: LifeSimConfig = {
    ...DEFAULT_SOL_CONFIG,
    ...(config ?? {}),
  };
  const day = Math.max(1, Math.floor(overrides.day ?? 1));
  const slot: TimeSlot = overrides.slot ?? 'morning';
  const { season, dayOfSeason } = getSeasonForDay(day, mergedConfig.seasonLength);
  const weekday = getWeekdayForDay(day);
  const weather = computeWeather(rngSeed, day, season);
  const maxEnergy = 100;
  const energy = clamp100(overrides.energy ?? maxEnergy);
  const mood = clamp100(overrides.mood ?? 70);
  const stats: LifeStatsState = overrides.stats
    ? {
        charm: { ...overrides.stats.charm },
        wit: { ...overrides.stats.wit },
        craft: { ...overrides.stats.craft },
        fitness: { ...overrides.stats.fitness },
        empathy: { ...overrides.stats.empathy },
      }
    : {
        charm: { ...DEFAULT_LIFE_STATS.charm },
        wit: { ...DEFAULT_LIFE_STATS.wit },
        craft: { ...DEFAULT_LIFE_STATS.craft },
        fitness: { ...DEFAULT_LIFE_STATS.fitness },
        empathy: { ...DEFAULT_LIFE_STATS.empathy },
      };

  return {
    config: mergedConfig,
    day,
    season,
    dayOfSeason,
    weekday,
    slot,
    weather,
    energy,
    maxEnergy,
    mood,
    condition: computeCondition(mood, energy, false),
    lateNightFatigue: false,
    stats,
  };
}

export function slotToTotalMinutes(day: number, slot: TimeSlot): number {
  const meta = SLOT_META[slot];
  return (Math.max(1, Math.floor(day)) - 1) * 1440 + meta.hour * 60 + meta.minute;
}

export interface LifeClockTransitionResult {
  state: GameStateSnapshot;
  slept: boolean;
  messages: string[];
  pills: string[];
}

export function sleepLifeRollover(
  state: GameStateSnapshot,
  ruleset: Ruleset,
  pack: WorldPack,
  options: { lateNight?: boolean; reason?: string } = {},
): LifeClockTransitionResult {
  const life = state.lifeSim ?? createInitialLifeSimState(undefined, state.rngSeed);
  const fatigued = Boolean(life.lateNightFatigue || options.lateNight);
  const nextDay = life.day + 1;
  const targetMinutes = slotToTotalMinutes(nextDay, 'morning');
  const deltaMinutes = Math.max(60, targetMinutes - state.clock.totalMinutes);
  const clockRes = advanceClockMinutes(state, deltaMinutes, ruleset, pack);

  const { season, dayOfSeason } = getSeasonForDay(nextDay, life.config.seasonLength);
  const weekday = getWeekdayForDay(nextDay);
  const weather = computeWeather(state.rngSeed, nextDay, season);
  const energy = fatigued ? Math.min(life.maxEnergy, 80) : life.maxEnergy;
  const nextMood = clamp100(fatigued ? life.mood - 5 : Math.max(life.mood, Math.min(72, life.mood + 8)));
  const condition = computeCondition(nextMood, energy, false);

  const nextLife: LifeSimState = {
    ...life,
    day: nextDay,
    season,
    dayOfSeason,
    weekday,
    slot: 'morning',
    weather,
    energy,
    mood: nextMood,
    condition,
    lateNightFatigue: false,
  };

  const messages: string[] = [];
  const labelPrefix = options.reason ? `${options.reason} ` : '';
  messages.push(
    `${labelPrefix}Woke up on ${weekday}, ${SEASON_LABELS[season]} ${dayOfSeason} (${WEATHER_LABELS[weather]}). Energy ${energy}/${life.maxEnergy}${fatigued ? ' (late-night fatigue)' : ''}.`,
  );
  for (const m of clockRes.messages) {
    if (!m.includes('Bounty board')) messages.push(m);
  }

  return {
    state: {
      ...clockRes.state,
      lifeSim: nextLife,
    },
    slept: true,
    messages,
    pills: [
      `${SEASON_LABELS[season]} ${dayOfSeason}`,
      WEATHER_LABELS[weather],
      ...(fatigued ? ['Fatigue 80/100'] : ['Rested 100/100']),
    ],
  };
}

export function advanceLifeSlot(
  state: GameStateSnapshot,
  ruleset: Ruleset,
  pack: WorldPack,
  options: {
    strenuous?: boolean;
    energyDelta?: number;
    moodDelta?: number;
    reason?: string;
  } = {},
): LifeClockTransitionResult {
  const life = state.lifeSim ?? createInitialLifeSimState(undefined, state.rngSeed);
  const currentIdx = TIME_SLOTS.indexOf(life.slot);

  if (currentIdx === TIME_SLOTS.length - 1) {
    const moodAdjustedState: GameStateSnapshot =
      options.moodDelta && options.moodDelta !== 0
        ? {
            ...state,
            lifeSim: { ...life, mood: clamp100(life.mood + options.moodDelta) },
          }
        : state;
    return sleepLifeRollover(moodAdjustedState, ruleset, pack, {
      lateNight: Boolean(options.strenuous || life.lateNightFatigue),
      reason: options.reason ?? 'Turned in after a late night.',
    });
  }

  const nextSlot = TIME_SLOTS[currentIdx + 1];
  const targetMinutes = slotToTotalMinutes(life.day, nextSlot);
  const deltaMinutes = Math.max(0, targetMinutes - state.clock.totalMinutes);
  const clockRes = advanceClockMinutes(state, deltaMinutes, ruleset, pack);

  const energy = clamp100(life.energy + (options.energyDelta ?? 0));
  const mood = clamp100(life.mood + (options.moodDelta ?? 0));
  const lateNightFatigue = life.lateNightFatigue;
  const condition = computeCondition(mood, energy, lateNightFatigue);

  const nextLife: LifeSimState = {
    ...life,
    slot: nextSlot,
    energy,
    mood,
    lateNightFatigue,
    condition,
  };

  const label = options.reason ?? 'Time passed.';
  return {
    state: {
      ...clockRes.state,
      lifeSim: nextLife,
    },
    slept: false,
    messages: [`${label} Now ${SLOT_META[nextSlot].label} (${SLOT_META[nextSlot].timeText}).`],
    pills: [SLOT_META[nextSlot].label, CONDITION_META[condition].label],
  };
}

export function relaxLifeSlot(
  state: GameStateSnapshot,
  ruleset: Ruleset,
  pack: WorldPack,
): LifeClockTransitionResult {
  const life = state.lifeSim ?? createInitialLifeSimState(undefined, state.rngSeed);
  if (life.slot === 'night') {
    return sleepLifeRollover(state, ruleset, pack, {
      lateNight: false,
      reason: 'Called it an early night and slept through till morning.',
    });
  }
  return advanceLifeSlot(state, ruleset, pack, {
    strenuous: false,
    energyDelta: 25,
    moodDelta: 10,
    reason: 'Relaxed and took a short nap (+25 Energy, +10 Mood).',
  });
}

export function formatLifeDateStamp(lifeSim: LifeSimState): string {
  return `${lifeSim.weekday} · ${SEASON_LABELS[lifeSim.season]} ${lifeSim.dayOfSeason}`;
}
