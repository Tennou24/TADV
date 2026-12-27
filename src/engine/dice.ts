import { AdvantageMode, DiceRollResult, DiceTermResult } from '../types/game';
import { randomInt } from './rng';

export interface ParsedDiceTerm {
  sign: 1 | -1;
  count: number;
  sides: number;
  keepMode?: 'kh' | 'kl';
  keepCount?: number;
  raw: string;
}

export interface ParsedDiceFormula {
  diceTerms: ParsedDiceTerm[];
  flatModifier: number;
}

/**
 * Parses notation like:
 *  - "1d20", "d20", "2d6+3", "1d8-1"
 *  - "2d20kh1" (keep highest 1 / advantage)
 *  - "2d20kl1" (keep lowest 1 / disadvantage)
 *  - "4d6kh3+1d4-2"
 */
export function formatD20Formula(modifier: number): string {
  const m = Math.trunc(modifier);
  if (m === 0) return '1d20';
  return m > 0 ? `1d20+${m}` : `1d20${m}`;
}

export function parseDiceFormula(rawFormula: string): ParsedDiceFormula {
  const cleaned = rawFormula
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/\+-/g, '-')
    .replace(/-\+/g, '-')
    .replace(/--/g, '+')
    .replace(/\+\+/g, '+');
  if (!cleaned) {
    return { diceTerms: [], flatModifier: 0 };
  }

  const normalized = cleaned.startsWith('+') || cleaned.startsWith('-') ? cleaned : `+${cleaned}`;
  const regex = /([+-])(?:(\d*)d(\d+)(?:(kh|kl)(\d+))?|(\d+))/g;

  const diceTerms: ParsedDiceTerm[] = [];
  let flatModifier = 0;
  let matchedLength = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(normalized)) !== null) {
    if (match.index !== matchedLength) {
      throw new Error(`Invalid dice notation near "${normalized.slice(matchedLength)}"`);
    }
    matchedLength += match[0].length;
    const sign: 1 | -1 = match[1] === '-' ? -1 : 1;

    if (match[3] !== undefined) {
      const count = match[2] === '' ? 1 : Number(match[2]);
      const sides = Number(match[3]);
      if (count < 1 || count > 100 || sides < 2 || sides > 1000) {
        throw new Error(`Dice term out of safe bounds: "${match[0]}"`);
      }
      const keepMode = match[4] as 'kh' | 'kl' | undefined;
      const keepCount = match[5] !== undefined ? Number(match[5]) : undefined;
      if (keepMode && (!keepCount || keepCount < 1 || keepCount > count)) {
        throw new Error(`Invalid keep count in "${match[0]}"`);
      }
      diceTerms.push({
        sign,
        count,
        sides,
        keepMode,
        keepCount,
        raw: match[0].replace(/^\+/, ''),
      });
    } else if (match[6] !== undefined) {
      flatModifier += sign * Number(match[6]);
    }
  }

  if (matchedLength !== normalized.length) {
    throw new Error(`Could not parse dice formula "${rawFormula}"`);
  }

  return { diceTerms, flatModifier };
}

export function combineDiceFormula(base: string, extraExpressions: string[]): string {
  let out = base.trim();
  for (const raw of extraExpressions) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    if (trimmed.startsWith('+') || trimmed.startsWith('-')) {
      out += trimmed;
    } else {
      out += `+${trimmed}`;
    }
  }
  return out;
}

export function applyAdvantageToFormula(formula: string, mode: AdvantageMode): string {
  if (mode === 'normal') return formula;
  const parsed = parseDiceFormula(formula);
  const firstD20Idx = parsed.diceTerms.findIndex(
    (t) => t.sign === 1 && t.count === 1 && t.sides === 20 && !t.keepMode,
  );
  if (firstD20Idx === -1) return formula;

  const replacement = mode === 'advantage' ? '2d20kh1' : '2d20kl1';
  const parts = parsed.diceTerms.map((t, idx) => {
    if (idx === firstD20Idx) return replacement;
    return t.sign === -1 ? `-${t.raw.replace(/^-/, '')}` : `+${t.raw.replace(/^-/, '')}`;
  });

  if (parsed.flatModifier > 0) parts.push(`+${parsed.flatModifier}`);
  if (parsed.flatModifier < 0) parts.push(`${parsed.flatModifier}`);

  return parts.join('').replace(/^\+/, '');
}

export interface RollOptions {
  dc?: number;
  critThreshold?: number;
  fumbleThreshold?: number;
  advantageMode?: AdvantageMode;
  extraExpressions?: string[];
}

export function rollDice(
  seed: number,
  rawFormula: string,
  options: RollOptions = {},
): { result: DiceRollResult; seed: number } {
  const advantageMode = options.advantageMode ?? 'normal';
  const combined = combineDiceFormula(rawFormula, options.extraExpressions ?? []);
  const effectiveFormula = applyAdvantageToFormula(combined, advantageMode);
  const parsed = parseDiceFormula(effectiveFormula);

  let currentSeed = seed;
  let total = parsed.flatModifier;
  let naturalD20: number | null = null;
  const terms: DiceTermResult[] = [];

  for (const term of parsed.diceTerms) {
    const rolls: number[] = [];
    for (let i = 0; i < term.count; i++) {
      const step = randomInt(currentSeed, 1, term.sides);
      rolls.push(step.value);
      currentSeed = step.seed;
    }

    let kept: number[];
    let dropped: number[];

    if (term.keepMode && term.keepCount) {
      const indexed = rolls.map((val, idx) => ({ val, idx }));
      indexed.sort((a, b) => (term.keepMode === 'kh' ? b.val - a.val : a.val - b.val));
      const keptIdx = new Set(indexed.slice(0, term.keepCount).map((x) => x.idx));
      kept = [];
      dropped = [];
      rolls.forEach((val, idx) => {
        if (keptIdx.has(idx)) kept.push(val);
        else dropped.push(val);
      });
    } else {
      kept = rolls;
      dropped = [];
    }

    if (naturalD20 === null && term.sign === 1 && term.sides === 20 && kept.length === 1) {
      naturalD20 = kept[0];
    }

    const subtotal = term.sign * kept.reduce((s, n) => s + n, 0);
    total += subtotal;
    terms.push({
      expression: term.raw,
      kept,
      dropped,
      subtotal,
    });
  }

  const critThreshold = options.critThreshold ?? 20;
  const fumbleThreshold = options.fumbleThreshold ?? 1;
  const crit = naturalD20 !== null && naturalD20 >= critThreshold;
  const fumble = naturalD20 !== null && naturalD20 <= fumbleThreshold;

  let passed: boolean | undefined;
  if (options.dc !== undefined) {
    if (crit) passed = true;
    else if (fumble) passed = false;
    else passed = total >= options.dc;
  }

  const outcomeSuffix =
    options.dc !== undefined
      ? ` vs DC ${options.dc} ${passed ? '✓' : '✗'}${crit ? ' CRIT!' : fumble ? ' FUMBLE!' : ''}`
      : crit
        ? ' CRIT!'
        : fumble
          ? ' FUMBLE!'
          : '';

  const rollDetail = terms
    .map((t) => (t.dropped.length ? `[${t.kept.join(',')} | drop ${t.dropped.join(',')}]` : `[${t.kept.join(',')}]`))
    .join(' + ');
  const modStr =
    parsed.flatModifier === 0
      ? ''
      : parsed.flatModifier > 0
        ? ` +${parsed.flatModifier}`
        : ` ${parsed.flatModifier}`;

  const summary = `🎲 ${total} (${effectiveFormula}: ${rollDetail}${modStr})${outcomeSuffix}`;

  return {
    result: {
      formula: effectiveFormula,
      terms,
      flatModifier: parsed.flatModifier,
      total,
      naturalD20,
      crit,
      fumble,
      dc: options.dc,
      passed,
      advantageMode,
      summary,
    },
    seed: currentSeed,
  };
}
