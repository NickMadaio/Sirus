import { describe, expect, it } from 'vitest'
import { MathError, evaluateExpression } from './safe-math.js'

describe('evaluateExpression', () => {
  it.each([
    ['2+2', 4],
    ['17*23', 391],
    ['2 + 3 * 4', 14],
    ['(2 + 3) * 4', 20],
    ['-3 + 5', 2],
    ['--3', 3],
    ['+4', 4],
    ['10 / 4', 2.5],
    ['10 % 4', 2],
    ['2 ^ 3 ^ 2', 512],
    ['2 ^ -1', 0.5],
    ['1.5 * 2', 3],
    ['.5 + .5', 1],
    ['1e3 + 1', 1001],
    ['((((1))))', 1],
  ])('%s = %s', (text, expected) => {
    expect(evaluateExpression(text)).toBe(expected)
  })

  it.each([
    ['', /empty/],
    ['   ', /empty/],
    ['1 / 0', /Division by zero/],
    ['1 % 0', /Division by zero/],
    ['2 +', /ends too early/],
    ['(1 + 2', /closing parenthesis/],
    ['1 + 2)', /after the expression/],
    ['* 3', /Unexpected "\*"/],
    ['1 2', /after the expression/],
    ['abc', /Unexpected "a"/],
    ['process.exit()', /Unexpected "p"/],
    ['1; 2', /Unexpected ";"/],
    ['7.', /Bad number|Unexpected/],
    ['1.2.3', /after the expression/],
    ['9 ^ 9 ^ 9 ^ 9', /not a finite number/],
    ['('.repeat(60) + '1' + ')'.repeat(60), /nested/],
    ['1+'.repeat(150) + '1', /too long/],
  ])('rejects %j', (text, message) => {
    expect(() => evaluateExpression(text)).toThrow(MathError)
    expect(() => evaluateExpression(text)).toThrow(message)
  })
})
