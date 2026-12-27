import { describe, expect, it } from 'vitest';
import { applyAdvantageToFormula, parseDiceFormula, rollDice } from '../engine/dice';

describe('dice engine', () => {
  it('parses NdM+K, kh/kl, and multi-term notation', () => {
    const parsed = parseDiceFormula('4d6kh3+1d4-2');
    expect(parsed.diceTerms).toHaveLength(2);
    expect(parsed.diceTerms[0]).toMatchObject({ count: 4, sides: 6, keepMode: 'kh', keepCount: 3 });
    expect(parsed.diceTerms[1]).toMatchObject({ count: 1, sides: 4 });
    expect(parsed.flatModifier).toBe(-2);
  });

  it('converts 1d20 to 2d20kh1/kl1 for advantage and disadvantage', () => {
    expect(applyAdvantageToFormula('1d20+3', 'advantage')).toBe('2d20kh1+3');
    expect(applyAdvantageToFormula('1d20+3', 'disadvantage')).toBe('2d20kl1+3');
    expect(applyAdvantageToFormula('2d6+1', 'advantage')).toBe('2d6+1');
  });

  it('is 100% deterministic for a given seed', () => {
    const a = rollDice(12345, '2d20kh1+4', { dc: 14 });
    const b = rollDice(12345, '2d20kh1+4', { dc: 14 });
    expect(a.result).toEqual(b.result);
    expect(a.seed).toBe(b.seed);
  });

  it('keeps highest or lowest accurately', () => {
    const adv = rollDice(999, '2d20kh1');
    expect(adv.result.terms[0].kept).toHaveLength(1);
    expect(adv.result.terms[0].dropped).toHaveLength(1);
    expect(adv.result.terms[0].kept[0]).toBeGreaterThanOrEqual(adv.result.terms[0].dropped[0]);

    const dis = rollDice(999, '2d20kl1');
    expect(dis.result.terms[0].kept[0]).toBeLessThanOrEqual(dis.result.terms[0].dropped[0]);
  });

  it('normalizes signed modifiers cleanly', () => {
    const neg = parseDiceFormula('1d20+-1');
    expect(neg.flatModifier).toBe(-1);
    const rolled = rollDice(42, '1d20+-1');
    expect(rolled.result.total).toBe(rolled.result.terms[0].kept[0] - 1);
  });

  it('rejects malformed or out-of-bounds dice formulas', () => {
    expect(() => parseDiceFormula('999d20')).toThrow();
    expect(() => parseDiceFormula('1d20+oops')).toThrow();
  });
});
