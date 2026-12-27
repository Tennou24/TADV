import { describe, expect, it } from 'vitest';
import { applyRounding, evaluateExpression } from '../engine/expression';

describe('safe expression evaluator', () => {
  it('evaluates arithmetic with precedence and parentheses', () => {
    expect(evaluateExpression('35 + vit * 9 + (level - 1) * 14', { vit: 10, level: 2 })).toBe(139);
    expect(evaluateExpression('floor(str * 1.6 + dex * 0.6)', { str: 13, dex: 12 })).toBe(28);
  });

  it('supports whitelisted helper functions and comparisons', () => {
    expect(evaluateExpression('max(str, dex, int)', { str: 8, dex: 14, int: 11 })).toBe(14);
    expect(evaluateExpression('clamp(x, 10, 20)', { x: 25 })).toBe(20);
    expect(evaluateExpression('hp < 50', { hp: 30 })).toBe(1);
    expect(evaluateExpression('hp < 50', { hp: 60 })).toBe(0);
  });

  it('safely handles division by zero', () => {
    expect(evaluateExpression('100 / 0')).toBe(0);
    expect(evaluateExpression('10 % 0')).toBe(0);
  });

  it('rejects arbitrary function calls or unsafe syntax', () => {
    expect(() => evaluateExpression('constructor("return 1")')).toThrow();
    expect(() => evaluateExpression('alert(1)')).toThrow();
    expect(() => evaluateExpression('missingVar + 1', {}, { strictVars: true })).toThrow();
  });

  it('applies rounding modes accurately', () => {
    expect(applyRounding(4.9, 'floor')).toBe(4);
    expect(applyRounding(4.1, 'ceil')).toBe(5);
    expect(applyRounding(4.6, 'round')).toBe(5);
    expect(applyRounding(4.6, 'none')).toBeCloseTo(4.6);
  });
});
