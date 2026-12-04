import { describe, expect, it } from 'vitest';
import { evaluateExpression } from '../../../src/ui/lib/evaluate';

describe('evaluateExpression', () => {
  it.each([
    ['12', 12],
    ['12,5', 12.5],
    ['210/2', 105],
    ['1 + 2 * 3', 7],
    ['(1 + 2) * 3', 9],
    ['-4.5', -4.5],
    ['--2', 2],
    ['.5', 0.5],
  ])('%s = %d', (input, expected) => {
    expect(evaluateExpression(input)).toBeCloseTo(expected);
  });

  it.each(['', 'abc', '1+', '(1', '1/0', 'alert(1)', '2**3'])('rejects %s', (input) => {
    expect(evaluateExpression(input)).toBeNull();
  });
});
