import { describe, expect, it } from 'vitest'
import { displayText, expandBraces, expandText } from './expand.js'
import { compileGlob, globMatches, hasGlobChars, shellGlobRegex } from './glob.js'
import { DYNAMIC } from './shell/types.js'

describe('expandText', () => {
  const env = { HOME: '/h', A: 'x y', EMPTY: '' }

  it.each([
    ['~', '/h', false],
    ['~/a', '/h/a', false],
    ['$HOME/a', '/h/a', false],
    ['${HOME}/a', '/h/a', false],
    ['$A', 'x y', false],
    ['$EMPTY/a', '/a', false],
    ['a~b', 'a~b', false],
    ['~root', '~root', true],
    ['$NOPE', '$NOPE', true],
    ['${NOPE}', '${NOPE}', true],
    ['${NOPE:-/}', '/', true],
    ['${NOPE-/x}', '/x', true],
    ['${A:-/}', 'x y', false],
    ['$$', '$$', true],
    ['$1', '$1', true],
    [`a${DYNAMIC}`, `a${DYNAMIC}`, true],
  ])('%s -> %s', (text, expected, unresolved) => {
    const result = expandText(text, env)
    expect(result.text).toBe(expected)
    expect(result.unresolved).toBe(unresolved)
  })

  it('offers worst-case readings for unknown parts', () => {
    expect(expandText('$NOPE/x', env).alternates).toEqual(['/x', 'DYNAMIC/x'])
    expect(expandText(`${DYNAMIC}/x`, env).alternates).toEqual(['/x', 'DYNAMIC/x'])
    expect(expandText('/plain', env).alternates).toEqual([])
  })

  it('has no home when env.HOME is missing', () => {
    expect(expandText('~/x', {}).unresolved).toBe(true)
  })

  it('shows computed parts readably', () => {
    expect(displayText(`rm ${DYNAMIC}/x`)).toBe('rm $(...)/x')
  })
})

describe('expandBraces', () => {
  it.each([
    ['plain', ['plain']],
    ['/{bin,usr}', ['/bin', '/usr']],
    ['{rm,-rf,/}', ['rm', '-rf', '/']],
    ['a{b,c}d{e,f}', ['abde', 'abdf', 'acde', 'acdf']],
    ['{a,{b,c}}', ['a', 'b', 'c']],
    ['{1..3}', ['1', '2', '3']],
    ['{3..1}', ['3', '2', '1']],
    ['{a..c}', ['a', 'b', 'c']],
    ['${HOME}', ['${HOME}']],
    ['${A:-b,c}', ['${A:-b,c}']],
    ['{single}', ['{single}']],
    ['{unclosed', ['{unclosed']],
    ['{}', ['{}']],
  ])('%s', (text, expected) => {
    expect(expandBraces(text)).toEqual(expected)
  })

  it('refuses to explode', () => {
    expect(expandBraces('{1..100}{1..100}')).toEqual(['{1..100}{1..100}'])
  })
})

describe('globs', () => {
  it.each([
    ['a*', 'abc', false, true],
    ['a*', 'a/b', false, true],
    ['a*', 'a/b', true, false],
    ['a**', 'a/b/c', true, true],
    ['a?c', 'abc', true, true],
    ['a?c', 'a/c', true, false],
    ['[ab]x', 'bx', true, true],
    ['[!ab]x', 'bx', true, false],
    ['[ab', '[ab', true, true],
    ['a.b', 'axb', false, false],
    ['a(b)+', 'a(b)+', false, true],
  ])('%s vs %s (path mode %s)', (pattern, text, pathMode, expected) => {
    expect(globMatches(pattern, text, pathMode)).toBe(expected)
  })

  it('knows glob characters', () => {
    expect(hasGlobChars('a*')).toBe(true)
    expect(hasGlobChars('abc')).toBe(false)
  })

  it('keeps dotfiles out of * but not out of .*', () => {
    expect(shellGlobRegex('/h/*').test('/h/.ssh')).toBe(false)
    expect(shellGlobRegex('/h/.*').test('/h/.ssh')).toBe(true)
    expect(shellGlobRegex('/h/.s?h').test('/h/.ssh')).toBe(true)
    expect(compileGlob('x').test('x')).toBe(true)
  })
})
