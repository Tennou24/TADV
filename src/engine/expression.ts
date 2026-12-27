/**
 * Safe recursive-descent math & logic expression evaluator.
 * Strictly NO eval() or new Function() — safe for user-editable ruleset JSON.
 *
 * Supported:
 * - Numbers (int / float)
 * - Variables from `vars` map
 * - +, -, *, /, %, parentheses, unary +/-
 * - Comparisons: <, <=, >, >=, ==, != (return 1 or 0)
 * - Functions: floor, ceil, round, min, max, abs, clamp
 */

type Token =
  | { type: 'number'; value: number }
  | { type: 'ident'; name: string }
  | { type: 'op'; op: string }
  | { type: 'paren'; value: '(' | ')' }
  | { type: 'comma' };

const SAFE_FUNCTIONS: Record<string, (...args: number[]) => number> = {
  floor: (a) => Math.floor(a ?? 0),
  ceil: (a) => Math.ceil(a ?? 0),
  round: (a) => Math.round(a ?? 0),
  abs: (a) => Math.abs(a ?? 0),
  min: (...args) => (args.length ? Math.min(...args) : 0),
  max: (...args) => (args.length ? Math.max(...args) : 0),
  clamp: (val, lo, hi) => Math.min(Math.max(val ?? 0, lo ?? 0), hi ?? 0),
};

function tokenize(input: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;

  while (i < input.length) {
    const ch = input[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }

    if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(input[i + 1] ?? ''))) {
      let numStr = '';
      while (i < input.length && /[0-9.]/.test(input[i])) {
        numStr += input[i++];
      }
      const parsed = Number(numStr);
      if (!Number.isFinite(parsed)) {
        throw new Error(`Invalid number literal: "${numStr}"`);
      }
      tokens.push({ type: 'number', value: parsed });
      continue;
    }

    if (/[a-zA-Z_]/.test(ch)) {
      let name = '';
      while (i < input.length && /[a-zA-Z0-9_]/.test(input[i])) {
        name += input[i++];
      }
      tokens.push({ type: 'ident', name });
      continue;
    }

    if (ch === '(' || ch === ')') {
      tokens.push({ type: 'paren', value: ch });
      i++;
      continue;
    }

    if (ch === ',') {
      tokens.push({ type: 'comma' });
      i++;
      continue;
    }

    const twoChar = input.slice(i, i + 2);
    if (['<=', '>=', '==', '!='].includes(twoChar)) {
      tokens.push({ type: 'op', op: twoChar });
      i += 2;
      continue;
    }

    if (['+', '-', '*', '/', '%', '<', '>'].includes(ch)) {
      tokens.push({ type: 'op', op: ch });
      i++;
      continue;
    }

    throw new Error(`Unexpected character "${ch}" in expression "${input}"`);
  }

  return tokens;
}

class Parser {
  private pos = 0;
  private tokens: Token[];
  private vars: Record<string, number>;
  private strictVars: boolean;

  constructor(tokens: Token[], vars: Record<string, number>, strictVars: boolean) {
    this.tokens = tokens;
    this.vars = vars;
    this.strictVars = strictVars;
  }

  private peek(): Token | undefined {
    return this.tokens[this.pos];
  }

  private consume(): Token {
    const tok = this.tokens[this.pos++];
    if (!tok) {
      throw new Error('Unexpected end of expression');
    }
    return tok;
  }

  parse(): number {
    if (this.tokens.length === 0) return 0;
    const result = this.parseComparison();
    if (this.pos < this.tokens.length) {
      throw new Error(`Unexpected trailing token in expression`);
    }
    return Number.isFinite(result) ? result : 0;
  }

  private parseComparison(): number {
    let left = this.parseAdditive();
    while (true) {
      const tok = this.peek();
      if (tok?.type === 'op' && ['<', '<=', '>', '>=', '==', '!='].includes(tok.op)) {
        this.consume();
        const right = this.parseAdditive();
        switch (tok.op) {
          case '<':
            left = left < right ? 1 : 0;
            break;
          case '<=':
            left = left <= right ? 1 : 0;
            break;
          case '>':
            left = left > right ? 1 : 0;
            break;
          case '>=':
            left = left >= right ? 1 : 0;
            break;
          case '==':
            left = left === right ? 1 : 0;
            break;
          case '!=':
            left = left !== right ? 1 : 0;
            break;
        }
      } else {
        break;
      }
    }
    return left;
  }

  private parseAdditive(): number {
    let left = this.parseMultiplicative();
    while (true) {
      const tok = this.peek();
      if (tok?.type === 'op' && (tok.op === '+' || tok.op === '-')) {
        this.consume();
        const right = this.parseMultiplicative();
        left = tok.op === '+' ? left + right : left - right;
      } else {
        break;
      }
    }
    return left;
  }

  private parseMultiplicative(): number {
    let left = this.parseUnary();
    while (true) {
      const tok = this.peek();
      if (tok?.type === 'op' && (tok.op === '*' || tok.op === '/' || tok.op === '%')) {
        this.consume();
        const right = this.parseUnary();
        if (tok.op === '*') {
          left = left * right;
        } else if (tok.op === '/') {
          left = right === 0 ? 0 : left / right;
        } else {
          left = right === 0 ? 0 : left % right;
        }
      } else {
        break;
      }
    }
    return left;
  }

  private parseUnary(): number {
    const tok = this.peek();
    if (tok?.type === 'op' && (tok.op === '+' || tok.op === '-')) {
      this.consume();
      const val = this.parseUnary();
      return tok.op === '-' ? -val : val;
    }
    return this.parsePrimary();
  }

  private parsePrimary(): number {
    const tok = this.consume();
    if (tok.type === 'number') {
      return tok.value;
    }

    if (tok.type === 'paren' && tok.value === '(') {
      const val = this.parseComparison();
      const close = this.consume();
      if (close.type !== 'paren' || close.value !== ')') {
        throw new Error('Missing closing parenthesis ")"');
      }
      return val;
    }

    if (tok.type === 'ident') {
      const next = this.peek();
      if (next?.type === 'paren' && next.value === '(') {
        const fn = SAFE_FUNCTIONS[tok.name];
        if (!fn) {
          throw new Error(`Disallowed or unknown function: "${tok.name}"`);
        }
        this.consume(); // '('
        const args: number[] = [];
        if (!(this.peek()?.type === 'paren' && (this.peek() as { value: string }).value === ')')) {
          while (true) {
            args.push(this.parseComparison());
            const sep = this.peek();
            if (sep?.type === 'comma') {
              this.consume();
            } else {
              break;
            }
          }
        }
        const close = this.consume();
        if (close.type !== 'paren' || close.value !== ')') {
          throw new Error(`Missing ")" after function "${tok.name}"`);
        }
        return fn(...args);
      }

      if (Object.prototype.hasOwnProperty.call(this.vars, tok.name)) {
        return this.vars[tok.name];
      }
      if (this.strictVars) {
        throw new Error(`Unknown variable: "${tok.name}"`);
      }
      return 0;
    }

    throw new Error(`Unexpected token in expression`);
  }
}

export function evaluateExpression(
  expression: string,
  vars: Record<string, number> = {},
  options: { strictVars?: boolean } = {},
): number {
  const tokens = tokenize(expression);
  const parser = new Parser(tokens, vars, options.strictVars ?? false);
  return parser.parse();
}

export function applyRounding(value: number, mode: 'floor' | 'ceil' | 'round' | 'none'): number {
  switch (mode) {
    case 'floor':
      return Math.floor(value);
    case 'ceil':
      return Math.ceil(value);
    case 'round':
      return Math.round(value);
    case 'none':
      return value;
  }
}
