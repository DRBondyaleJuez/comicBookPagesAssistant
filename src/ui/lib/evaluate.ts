/**
 * Evaluates a small arithmetic expression typed into a number field, such as
 * "210/2", "12 + 3*2" or "-(4.5)". Returns null for anything else. No eval.
 */
export function evaluateExpression(input: string): number | null {
  const src = input.replace(/,/g, '.').replace(/\s+/g, '');
  if (src === '') return null;
  let pos = 0;

  const peek = () => src[pos];

  function number(): number | null {
    const m = /^\d*\.?\d+(e[+-]?\d+)?|^\d+\./i.exec(src.slice(pos));
    if (!m) return null;
    pos += m[0].length;
    return Number(m[0]);
  }

  function factor(): number | null {
    const c = peek();
    if (c === '+' || c === '-') {
      pos++;
      const v = factor();
      return v === null ? null : c === '-' ? -v : v;
    }
    if (c === '(') {
      pos++;
      const v = expr();
      if (v === null || peek() !== ')') return null;
      pos++;
      return v;
    }
    return number();
  }

  function term(): number | null {
    let v = factor();
    while (v !== null && (peek() === '*' || peek() === '/')) {
      const op = src[pos++];
      const r = factor();
      if (r === null) return null;
      v = op === '*' ? v * r : v / r;
    }
    return v;
  }

  function expr(): number | null {
    let v = term();
    while (v !== null && (peek() === '+' || peek() === '-')) {
      const op = src[pos++];
      const r = term();
      if (r === null) return null;
      v = op === '+' ? v + r : v - r;
    }
    return v;
  }

  const result = expr();
  if (result === null || pos !== src.length || !Number.isFinite(result)) return null;
  return result;
}
