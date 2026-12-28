import { BountyQuest, GameStateSnapshot, WorldPack } from '../types/game';
import { ConditionTier, JobDef, JobProgress, LifeStatKey, RentState } from '../types/lifeSim';
import { Ruleset } from '../types/ruleset';
import { advanceLifeSlot, computeCondition } from './lifeClock';
import { getSynergyNpcsAtVenue } from './lifeSchedules';
import { applyBondDelta, createInitialRelationship } from './relationships';

export const JOB_PROMOTION_THRESHOLDS = [0, 3, 7, 12, 18] as const;
export const SCHEDULED_RELIABILITY_BONUS = 1.2;
export const SYNERGY_XP_MULTIPLIER = 1.35;
export const SYNERGY_BOND_BONUS = 20;
export const RAINY_INDOOR_XP_MULTIPLIER = 1.25;
export const INDOOR_VENUE_IDS = new Set(['hl_cafe', 'hl_bookstore', 'hl_library', 'hl_gym', 'hl_home']);
const AOI_HILL_FALLBACK_INDOOR_IDS = new Set(['ah_living', 'ah_kitchen', 'ah_cafe', 'ah_mart']);

export function getWorldJobs(state: Pick<GameStateSnapshot, 'lifeSim'>): JobDef[] {
  return Array.isArray(state.lifeSim?.jobs) ? state.lifeSim!.jobs! : [];
}

export function isIndoorVenue(
  state: Pick<GameStateSnapshot, 'lifeSim'>,
  venueNodeId: string,
): boolean {
  const custom = state.lifeSim?.indoorNodeIds;
  if (Array.isArray(custom)) return custom.includes(venueNodeId);
  if (state.lifeSim?.config.templateId === 'aoi_hill') {
    return AOI_HILL_FALLBACK_INDOOR_IDS.has(venueNodeId);
  }
  if (state.lifeSim?.config.templateId === 'harborlight') {
    return INDOOR_VENUE_IDS.has(venueNodeId);
  }
  return false;
}

const CONDITION_PAY_MULT: Record<ConditionTier, number> = {
  slump: 0.85,
  normal: 1.0,
  good: 1.1,
  peak: 1.2,
};

export function getWeekNumber(day: number): number {
  return Math.floor((Math.max(1, Math.floor(day)) - 1) / 7) + 1;
}

export function createInitialRentState(): RentState {
  return {
    lastPaidWeek: 0,
    overdueWeeks: 0,
    overdueAmount: 0,
    totalPaid: 0,
    loanBalance: 0,
  };
}

export function ensureRentState(state: Pick<GameStateSnapshot, 'lifeSim'>): RentState {
  return state.lifeSim?.rent ? { ...state.lifeSim.rent } : createInitialRentState();
}

export function getJobProgress(state: Pick<GameStateSnapshot, 'lifeSim'>, jobId: string): JobProgress {
  const existing = state.lifeSim?.jobProgress?.[jobId];
  return existing
    ? { ...existing }
    : { level: 1, shiftsCompleted: 0, enrolled: false };
}

export function computeJobLevel(shiftsCompleted: number): 1 | 2 | 3 | 4 | 5 {
  if (shiftsCompleted >= JOB_PROMOTION_THRESHOLDS[4]) return 5;
  if (shiftsCompleted >= JOB_PROMOTION_THRESHOLDS[3]) return 4;
  if (shiftsCompleted >= JOB_PROMOTION_THRESHOLDS[2]) return 3;
  if (shiftsCompleted >= JOB_PROMOTION_THRESHOLDS[1]) return 2;
  return 1;
}

function deterministicTip(rngSeed: number, day: number, shiftCount: number, tipMin: number, tipMax: number): number {
  const span = Math.max(1, tipMax - tipMin + 1);
  let x = (Math.floor(rngSeed) ^ Math.imul(day + 1, 0x9e3779b1) ^ Math.imul(shiftCount + 1, 0x85ebca6b)) >>> 0;
  x = Math.imul(x ^ (x >>> 15), 0xc2b2ae35) >>> 0;
  return tipMin + (x % span);
}

export function addLifeStatXp(
  stats: NonNullable<GameStateSnapshot['lifeSim']>['stats'],
  key: LifeStatKey,
  xpDelta: number,
): { stats: NonNullable<GameStateSnapshot['lifeSim']>['stats']; leveledUp: boolean; newLevel: number } {
  const cur = stats[key];
  const nextXp = Math.max(0, cur.xp + Math.round(xpDelta));
  const nextLevel = Math.min(10, 1 + Math.floor(nextXp / 100));
  return {
    stats: {
      ...stats,
      [key]: { level: nextLevel, xp: nextXp },
    },
    leveledUp: nextLevel > cur.level,
    newLevel: nextLevel,
  };
}

export interface JobPayPreview {
  basePay: number;
  estimatedTipMin: number;
  estimatedTipMax: number;
  levelMult: number;
  reliabilityMult: number;
  conditionMult: number;
  synergyActive: boolean;
  xpGain: number;
}

export function previewJobShift(
  state: GameStateSnapshot,
  job: JobDef,
): JobPayPreview {
  const life = state.lifeSim!;
  const prog = getJobProgress(state, job.id);
  const levelMult = 1 + (prog.level - 1) * 0.15;
  const reliabilityMult = prog.enrolled ? SCHEDULED_RELIABILITY_BONUS : 1;
  const conditionMult = CONDITION_PAY_MULT[life.condition];
  const synergyNpcs = getSynergyNpcsAtVenue(state, job.venueNodeId);
  const synergyActive = synergyNpcs.length > 0;
  const basePay = Math.round(job.basePay * levelMult * reliabilityMult * conditionMult);
  const rainMult = life.weather === 'rainy' && isIndoorVenue(state, job.venueNodeId) ? RAINY_INDOOR_XP_MULTIPLIER : 1;
  const xpGain = Math.round(job.statXp * (synergyActive ? SYNERGY_XP_MULTIPLIER : 1) * rainMult);
  return {
    basePay,
    estimatedTipMin: Math.round(job.tipMin * conditionMult),
    estimatedTipMax: Math.round(job.tipMax * conditionMult),
    levelMult,
    reliabilityMult,
    conditionMult,
    synergyActive,
    xpGain,
  };
}

export interface WorkShiftResult {
  ok: boolean;
  state: GameStateSnapshot;
  pay: number;
  tip: number;
  xpGain: number;
  promotedTo?: number;
  synergyBondNames: string[];
  slept: boolean;
  message: string;
  pills: string[];
}

export function performJobShift(
  state: GameStateSnapshot,
  job: JobDef,
  ruleset: Ruleset,
  pack: WorldPack,
): WorkShiftResult {
  const life = state.lifeSim;
  if (!life) {
    return { ok: false, state, pay: 0, tip: 0, xpGain: 0, synergyBondNames: [], slept: false, message: 'No Slice of Life state.', pills: [] };
  }
  const prog = getJobProgress(state, job.id);
  const preview = previewJobShift(state, job);
  const tip = deterministicTip(state.rngSeed, life.day, prog.shiftsCompleted, preview.estimatedTipMin, preview.estimatedTipMax);
  const totalPay = preview.basePay + tip;

  const statRes = addLifeStatXp(life.stats, job.statKey, preview.xpGain);
  const nextShifts = prog.shiftsCompleted + 1;
  const nextLevel = computeJobLevel(nextShifts);
  const promotedTo = nextLevel > prog.level ? nextLevel : undefined;

  // Apply Synergy +20 Bond to co-located Tier 2+ NPCs
  const synergyNpcs = getSynergyNpcsAtVenue(state, job.venueNodeId);
  const nextEntities = { ...state.entities };
  const synergyBondNames: string[] = [];
  for (const npc of synergyNpcs) {
    const rel = npc.relationship ?? createInitialRelationship({ met: true });
    const bondRes = applyBondDelta(rel, SYNERGY_BOND_BONUS, {
      pace: life.config.bondPace,
      currentDay: life.day,
      source: 'hangout',
    });
    nextEntities[npc.id] = { ...npc, relationship: bondRes.relationship };
    synergyBondNames.push(npc.name.split(' ')[0]);
  }

  const nextGold = (state.currencies.gold ?? 0) + totalPay;
  const energySpent = life.energy < job.energyCost ? life.energy : job.energyCost;
  const targetNodeId = state.dynamicNodes.some((n) => n.id === job.venueNodeId)
    ? job.venueNodeId
    : state.currentNodeId;
  const baseWithWork: GameStateSnapshot = {
    ...state,
    currentNodeId: targetNodeId,
    currencies: { ...state.currencies, gold: nextGold },
    entities: nextEntities,
    lifeSim: {
      ...life,
      stats: statRes.stats,
      jobProgress: {
        ...(life.jobProgress ?? {}),
        [job.id]: {
          ...prog,
          level: nextLevel,
          shiftsCompleted: nextShifts,
        },
      },
    },
  };

  const slotRes = advanceLifeSlot(baseWithWork, ruleset, pack, {
    strenuous: true,
    energyDelta: -energySpent,
    moodDelta: life.energy < job.energyCost ? -6 : -2,
    reason: `Worked shift: ${job.title} (+${totalPay}¢ incl. ${tip}¢ tips).`,
  });

  const parts = [`Worked ${job.title}: +${totalPay}¢ (${preview.basePay}¢ + ${tip}¢ tips), +${preview.xpGain} ${job.statKey} XP.`];
  if (prog.enrolled) parts.push('Scheduled +20% bonus.');
  if (promotedTo) parts.push(`Promoted to Lv ${promotedTo}!`);
  if (statRes.leveledUp) parts.push(`${job.statKey} leveled up to Lv ${statRes.newLevel}!`);
  if (synergyBondNames.length) parts.push(`✨ Synergy w/ ${synergyBondNames.join(', ')} (+XP & Bond).`);

  const pills = [
    `+${totalPay}¢`,
    `+${preview.xpGain} XP`,
    ...(promotedTo ? [`Lv ${promotedTo}!`] : []),
    ...(synergyBondNames.length ? ['✨ Synergy'] : []),
    ...slotRes.pills,
  ];

  return {
    ok: true,
    state: slotRes.state,
    pay: preview.basePay,
    tip,
    xpGain: preview.xpGain,
    promotedTo,
    synergyBondNames,
    slept: slotRes.slept,
    message: parts.join(' '),
    pills,
  };
}

export function performTrainActivity(
  state: GameStateSnapshot,
  statKey: LifeStatKey,
  label: string,
  venueNodeId: string,
  ruleset: Ruleset,
  pack: WorldPack,
): { ok: boolean; state: GameStateSnapshot; xpGain: number; slept: boolean; message: string; pills: string[] } {
  const life = state.lifeSim;
  if (!life) {
    return { ok: false, state, xpGain: 0, slept: false, message: 'No Slice of Life state.', pills: [] };
  }
  const synergyNpcs = getSynergyNpcsAtVenue(state, venueNodeId);
  const rainMult = life.weather === 'rainy' && isIndoorVenue(state, venueNodeId) ? RAINY_INDOOR_XP_MULTIPLIER : 1;
  const xpGain = Math.round(45 * (synergyNpcs.length > 0 ? SYNERGY_XP_MULTIPLIER : 1) * rainMult);
  const statRes = addLifeStatXp(life.stats, statKey, xpGain);

  const nextEntities = { ...state.entities };
  const synergyNames: string[] = [];
  for (const npc of synergyNpcs) {
    const rel = npc.relationship ?? createInitialRelationship({ met: true });
    const bondRes = applyBondDelta(rel, SYNERGY_BOND_BONUS, {
      pace: life.config.bondPace,
      currentDay: life.day,
      source: 'hangout',
    });
    nextEntities[npc.id] = { ...npc, relationship: bondRes.relationship };
    synergyNames.push(npc.name.split(' ')[0]);
  }

  const pre: GameStateSnapshot = {
    ...state,
    entities: nextEntities,
    lifeSim: {
      ...life,
      stats: statRes.stats,
    },
  };
  const slotRes = advanceLifeSlot(pre, ruleset, pack, {
    strenuous: statKey === 'fitness',
    energyDelta: -22,
    moodDelta: 4,
    reason: label,
  });

  const parts = [`${label}: +${xpGain} ${statKey} XP.`];
  if (rainMult > 1) parts.push('Rainy indoor bonus (+25% XP).');
  if (statRes.leveledUp) parts.push(`${statKey} reached Lv ${statRes.newLevel}!`);
  if (synergyNames.length) parts.push(`✨ Synergy w/ ${synergyNames.join(', ')}.`);

  return {
    ok: true,
    state: slotRes.state,
    xpGain,
    slept: slotRes.slept,
    message: parts.join(' '),
    pills: [
      `+${xpGain} ${statKey} XP`,
      ...(synergyNames.length ? ['✨ Synergy'] : []),
      ...(rainMult > 1 ? ['Rainy Bonus'] : []),
      ...slotRes.pills,
    ],
  };
}

export function getRentDueAmount(state: GameStateSnapshot): number {
  const life = state.lifeSim;
  if (!life || !life.config.rentEnabled) return 0;
  const rent = ensureRentState(state);
  const currentWeek = getWeekNumber(life.day);
  const currentDue = rent.lastPaidWeek < currentWeek ? life.config.weeklyRent : 0;
  return rent.overdueAmount + currentDue;
}

export function payRentNow(
  state: GameStateSnapshot,
  mode: 'pay' | 'loan' = 'pay',
): { ok: boolean; state: GameStateSnapshot; paid: number; message: string } {
  const life = state.lifeSim;
  if (!life || !life.config.rentEnabled) {
    return { ok: false, state, paid: 0, message: 'Rent is disabled in Cozy mode.' };
  }
  const rent = ensureRentState(state);
  const currentWeek = getWeekNumber(life.day);
  const dueNow = getRentDueAmount(state);
  if (dueNow <= 0) {
    return { ok: false, state, paid: 0, message: 'Rent is already paid up for this week!' };
  }

  if (mode === 'loan') {
    const existingLoan = rent.loanBalance ?? 0;
    const maxLoan = rent.overdueAmount > 0 ? rent.overdueAmount : life.config.weeklyRent;
    if (existingLoan >= maxLoan) {
      return {
        ok: false,
        state,
        paid: 0,
        message: `You already have an active ${existingLoan}¢ Harbor Loan covering this balance. Repay it before borrowing again.`,
      };
    }
    const loanAmt = Math.max(0, maxLoan - existingLoan);
    return {
      ok: true,
      state: {
        ...state,
        currencies: { ...state.currencies, gold: (state.currencies.gold ?? 0) + loanAmt },
        lifeSim: {
          ...life,
          rent: {
            ...rent,
            loanBalance: existingLoan + loanAmt,
          },
        },
      },
      paid: 0,
      message: `Harbor Cooperative fronted an interest-free ${loanAmt}¢ safety-net loan (repay whenever ready).`,
    };
  }

  const gold = state.currencies.gold ?? 0;
  if (gold < dueNow) {
    return { ok: false, state, paid: 0, message: `Need ${dueNow}¢ to cover rent (${gold}¢ on hand).` };
  }

  const nextMood = Math.min(100, life.mood + (rent.overdueWeeks > 0 ? 10 : 4));
  return {
    ok: true,
    state: {
      ...state,
      currencies: { ...state.currencies, gold: gold - dueNow },
      lifeSim: {
        ...life,
        mood: nextMood,
        condition: computeCondition(nextMood, life.energy, life.lateNightFatigue),
        rent: {
          ...rent,
          lastPaidWeek: currentWeek,
          overdueAmount: 0,
          overdueWeeks: 0,
          totalPaid: rent.totalPaid + dueNow,
        },
      },
    },
    paid: dueNow,
    message: `Paid ${dueNow}¢ rent for Week ${currentWeek}. Home sweet studio!`,
  };
}

/**
 * Runs on sleep rollover when transitioning from Sunday (previousDay) -> Monday (new day).
 * Auto-deducts weekly rent when funds cover it; otherwise marks Overdue + mild Mood dip (zero game-over).
 */
export function processSundayRentRollover(
  state: GameStateSnapshot,
  previousDay: number,
): { state: GameStateSnapshot; message?: string; overdue?: boolean } {
  const life = state.lifeSim;
  if (!life || !life.config.rentEnabled) return { state };
  const closingWeekdayIndex = (Math.max(1, Math.floor(previousDay)) - 1) % 7;
  if (closingWeekdayIndex !== 6) return { state }; // Only trigger right after Sunday ends

  const closingWeek = getWeekNumber(previousDay);
  const rent = ensureRentState(state);
  if (rent.lastPaidWeek >= closingWeek) return { state };

  const weeklyRent = life.config.weeklyRent;
  const gold = state.currencies.gold ?? 0;
  if (gold >= weeklyRent) {
    return {
      state: {
        ...state,
        currencies: { ...state.currencies, gold: gold - weeklyRent },
        lifeSim: {
          ...life,
          rent: {
            ...rent,
            lastPaidWeek: closingWeek,
            totalPaid: rent.totalPaid + weeklyRent,
          },
        },
      },
      message: `Sunday Rent Paid: -${weeklyRent}¢ for Week ${closingWeek}.`,
      overdue: false,
    };
  }

  const nextMood = Math.min(life.mood, Math.max(10, life.mood - 12));
  return {
    state: {
      ...state,
      lifeSim: {
        ...life,
        mood: nextMood,
        condition: computeCondition(nextMood, life.energy, life.lateNightFatigue),
        rent: {
          ...rent,
          overdueWeeks: rent.overdueWeeks + 1,
          overdueAmount: rent.overdueAmount + weeklyRent,
        },
      },
    },
    message: `Rent Overdue (${weeklyRent}¢ short for Week ${closingWeek}). Mild stress (-12 Mood). No game-over — work a shift or take a Harbor Loan in Life → Jobs & Bills.`,
    overdue: true,
  };
}

export function createStarterErrands(day = 1): BountyQuest[] {
  return [
    {
      id: 'sol_err_cafe_beans',
      templateId: 'sol_err_cafe_beans',
      title: 'Cover Beacon Roast Rush',
      description: 'Mika needs a reliable extra pair of hands for a busy morning pour at Beacon Roast Cafe.',
      objectiveType: 'onNodeEntered',
      targetId: 'hl_cafe',
      targetLabel: 'Beacon Roast Cafe',
      requiredCount: 1,
      progress: 0,
      rewardGold: 45,
      rewardXp: 0,
      status: 'available',
      isDynamic: true,
      createdDay: day,
      category: 'deliver',
      giverName: 'Mika Sato',
      giverNodeId: 'hl_cafe',
    },
    {
      id: 'sol_err_ren_catalog',
      templateId: 'sol_err_ren_catalog',
      title: 'Label Rare Paperbacks',
      description: 'Help Ren catalogue coastal essay editions sitting behind the counter at Saltwind Bookstore.',
      objectiveType: 'onNodeEntered',
      targetId: 'hl_bookstore',
      targetLabel: 'Saltwind Bookstore',
      requiredCount: 1,
      progress: 0,
      rewardGold: 40,
      rewardXp: 0,
      status: 'available',
      isDynamic: true,
      createdDay: day,
      category: 'investigate',
      giverName: 'Ren Takahashi',
      giverNodeId: 'hl_bookstore',
    },
    {
      id: 'sol_err_noa_samples',
      templateId: 'sol_err_noa_samples',
      title: 'Check Low-Tide Beds',
      description: 'Noa asked someone to walk Tidepool Park and verify the new sea-lavender markers.',
      objectiveType: 'onNodeEntered',
      targetId: 'hl_park',
      targetLabel: 'Tidepool Park',
      requiredCount: 1,
      progress: 0,
      rewardGold: 38,
      rewardXp: 0,
      status: 'available',
      isDynamic: true,
      createdDay: day,
      category: 'investigate',
      giverName: 'Noa Lind',
      giverNodeId: 'hl_park',
    },
    {
      id: 'sol_err_devon_mats',
      templateId: 'sol_err_devon_mats',
      title: 'Reset Seawall Lane Timers',
      description: 'Reset the outdoor lane board after lap swim for Devon at Seawall Gym.',
      objectiveType: 'onNodeEntered',
      targetId: 'hl_gym',
      targetLabel: 'Seawall Gym',
      requiredCount: 1,
      progress: 0,
      rewardGold: 42,
      rewardXp: 0,
      status: 'available',
      isDynamic: true,
      createdDay: day,
      category: 'deliver',
      giverName: 'Devon Reyes',
      giverNodeId: 'hl_gym',
    },
  ];
}
