import { describe, expect, it } from 'vitest'
import { applyEdits } from './apply-edits.js'
import { closestLine, locate, similarity } from './edit-match.js'

const FILE = [
  'function a() {',
  '  return 1',
  '}',
  '',
  'function b() {',
  '  return 2',
  '}',
  '',
].join('\n')

describe('locate', () => {
  it('finds an exact unique match with its line', () => {
    const out = locate(FILE, '  return 2')
    expect(out).toMatchObject({ kind: 'found', strategy: 'exact', range: { line: 6 } })
  })

  it('reports ambiguity with line numbers', () => {
    expect(locate(FILE, '}')).toEqual({ kind: 'ambiguous', lines: [3, 7] })
  })

  it('matches ignoring indentation and spacing', () => {
    const out = locate(FILE, 'function   b() {\nreturn 2\n}')
    expect(out).toMatchObject({ kind: 'found', strategy: 'whitespace', range: { line: 5 } })
  })

  it('matches a window that is at least 90% similar', () => {
    const content = ['alpha beta gamma delta epsilon', 'second line of text here ok', 'third'].join(
      '\n',
    )
    const search = 'alpha beta gamma delta epsilom\nsecond line of text here ok'
    expect(locate(content, search)).toMatchObject({ kind: 'found', strategy: 'similar' })
  })

  it('rejects windows below the threshold', () => {
    expect(locate(FILE, 'function zzz() {\n  return 99\n}')).toEqual({ kind: 'none' })
  })

  it('is ambiguous when two separate windows are similar', () => {
    const content = 'value = computeTotal(items)\nother\nvalue = computeTotal(items)'
    expect(locate(content, 'value = computeTotal(item)')).toMatchObject({
      kind: 'ambiguous',
      lines: [1, 3],
    })
  })

  it('returns none for blank searches and unmatched text', () => {
    expect(locate(FILE, '\t\t')).toEqual({ kind: 'none' })
    expect(locate(FILE, 'nothing like this')).toEqual({ kind: 'none' })
  })
})

describe('similarity and hints', () => {
  it('scores identical, empty and different strings', () => {
    expect(similarity('abc', 'abc')).toBe(1)
    expect(similarity('', '')).toBe(1)
    expect(similarity('abc', 'xyz')).toBe(0)
    expect(similarity('abcd', 'abce')).toBe(0.75)
  })

  it('names the closest line', () => {
    expect(closestLine(FILE, '  return 22')).toBe('closest line is 6')
    expect(closestLine(FILE, 'qqqqqqqqq')).toBeUndefined()
    expect(closestLine(FILE, '\n')).toBeUndefined()
  })
})

describe('applyEdits', () => {
  const cases: readonly {
    name: string
    content: string
    search: string
    replace: string
    expected: string
  }[] = [
    { name: 'exact', content: 'a\nb\nc\n', search: 'b', replace: 'B', expected: 'a\nB\nc\n' },
    {
      name: 'exact delete line',
      content: 'a\nb\nc\n',
      search: 'b\n',
      replace: '',
      expected: 'a\nc\n',
    },
    {
      name: 'whitespace-normalised',
      content: 'if (x) {\n    run()\n}\n',
      search: 'if (x) {\nrun()\n}\n',
      replace: 'if (y) {\n    go()\n}\n',
      expected: 'if (y) {\n    go()\n}\n',
    },
    {
      name: 'CRLF file, LF search',
      content: 'a\r\nb\r\nc\r\n',
      search: 'a\nb',
      replace: 'x\ny',
      expected: 'x\r\ny\r\nc\r\n',
    },
    {
      name: 'CRLF exact substring keeps indentation',
      content: 'a\r\n  b\r\nc\r\n',
      search: 'b\n',
      replace: 'B\n',
      expected: 'a\r\n  B\r\nc\r\n',
    },
  ]
  it.each(cases)('$name', ({ content, search, replace, expected }) => {
    const result = applyEdits(content, [{ search, replace }])
    expect(result).toMatchObject({ ok: true, content: expected })
  })

  it('applies edits in order, on the result of the previous one', () => {
    const result = applyEdits('one\ntwo\n', [
      { search: 'one', replace: 'uno' },
      { search: 'uno\ntwo', replace: 'uno\ndos' },
    ])
    expect(result).toMatchObject({
      ok: true,
      content: 'uno\ndos\n',
      strategies: ['exact', 'exact'],
    })
  })

  it('fails the whole batch on an ambiguous edit, naming lines', () => {
    const result = applyEdits('x\ny\nx\n', [{ search: 'x', replace: 'z' }])
    expect(result.ok).toBe(false)
    expect(result.ok ? '' : result.message).toContain('lines 1, 3')
  })

  it('fails with a hint when nothing matches', () => {
    const result = applyEdits('const total = 1\n', [
      { search: 'const totall = 12345', replace: 'x' },
    ])
    expect(result.ok ? '' : result.message).toContain('not found')
  })
})
