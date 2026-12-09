import { describe, expect, it } from 'vitest'
import { coerceToSchema } from './coerce.js'
import { findJsonObjects, normalizeJsonish, parseFirstObject, parseLenient } from './json-repair.js'
import { levenshtein, matchToolName } from './match-tool-name.js'
import { extractRawCalls, rawCallFromValue } from './raw-call.js'
import { stripCodeFence, stripThinkTags } from './strip.js'
import { exampleFor } from './example-args.js'

describe('stripping', () => {
  it('removes think blocks and a dangling thought', () => {
    expect(stripThinkTags('<think>plan</think>Hello')).toBe('Hello')
    expect(stripThinkTags('still thinking</think> Answer')).toBe('Answer')
    expect(stripThinkTags('plain')).toBe('plain')
  })

  it('unwraps a whole-text fence only', () => {
    expect(stripCodeFence('```json\n{"a":1}\n```')).toBe('{"a":1}')
    expect(stripCodeFence('```\nx\n```')).toBe('x')
    expect(stripCodeFence('before ```x``` after')).toBe('before ```x``` after')
  })
})

describe('lenient JSON', () => {
  it('fixes trailing commas and single quotes, leaving double-quoted text alone', () => {
    const parsed = parseLenient("{'a': 'it\\'s', \"b\": \"don't, }\", 'c': [1, 2,],}")
    expect(parsed?.value).toEqual({ a: "it's", b: "don't, }", c: [1, 2] })
    expect(parsed?.repairs).toEqual(['single-quotes', 'trailing-comma'])
  })

  it('escapes a double quote inside a single-quoted string', () => {
    expect(parseLenient(`{'a': 'say "hi"'}`)?.value).toEqual({ a: 'say "hi"' })
    expect(normalizeJsonish(`{'a': 'x\\ny'}`).out).toBe('{"a": "x\\ny"}')
  })

  it('returns undefined when nothing helps', () => {
    expect(parseLenient('{nope')).toBeUndefined()
  })

  it('finds balanced objects, ignoring braces in strings and unclosed ones', () => {
    expect(findJsonObjects('a {"x": "}"} b {"y": {"z": 1}} {broken')).toEqual([
      '{"x": "}"}',
      '{"y": {"z": 1}}',
    ])
  })

  it('extracts the first object from prose', () => {
    const parsed = parseFirstObject('Sure! {"a": 1,} hope that helps')
    expect(parsed?.value).toEqual({ a: 1 })
    expect(parsed?.repairs).toEqual(['extract-object', 'trailing-comma'])
    expect(parseFirstObject('{"a":1}')?.repairs).toEqual([])
    expect(parseFirstObject('no json here')).toBeUndefined()
  })
})

describe('tool name matching', () => {
  const offered = ['read_file', 'write_file', 'ls', 'rm']

  it('computes edit distance', () => {
    expect(levenshtein('kitten', 'sitting')).toBe(3)
    expect(levenshtein('', 'abc')).toBe(3)
    expect(levenshtein('same', 'same')).toBe(0)
  })

  it('keeps exact names unrepaired', () => {
    expect(matchToolName('read_file', offered)).toEqual({ name: 'read_file', repaired: false })
  })

  it('matches case, separators and a functions prefix', () => {
    expect(matchToolName('Read-File', offered)).toEqual({ name: 'read_file', repaired: true })
    expect(matchToolName('functions.readfile', offered)).toEqual({
      name: 'read_file',
      repaired: true,
    })
  })

  it('matches a near miss within two edits', () => {
    expect(matchToolName('read_fil', offered)?.name).toBe('read_file')
    expect(matchToolName('rread_fle', offered)?.name).toBe('read_file')
  })

  it('refuses far names, ties and short-name swaps', () => {
    expect(matchToolName('delete_everything', offered)).toBeUndefined()
    expect(matchToolName('cat', offered)).toBeUndefined()
    expect(matchToolName('xx', offered)).toBeUndefined()
    expect(matchToolName('x_file', ['a_file', 'b_file'])).toBeUndefined()
  })
})

describe('coercion', () => {
  const schema = {
    type: 'object',
    properties: {
      n: { type: 'integer' },
      s: { type: 'string' },
      b: { type: 'boolean' },
      list: { type: 'array', items: { type: 'number' } },
      inner: { type: 'object', properties: { k: { type: 'number' } } },
    },
  }

  it('fixes obvious slips and returns a new value', () => {
    const input = { n: '5', s: 7, b: 'true', list: '3', inner: { k: '2.5' }, extra: 'keep' }
    const out = coerceToSchema(schema, input)
    expect(out).toEqual({ n: 5, s: '7', b: true, list: [3], inner: { k: 2.5 }, extra: 'keep' })
    expect(input.n).toBe('5')
  })

  it('leaves values that do not clearly fit', () => {
    expect(coerceToSchema(schema, { n: 'five', b: 'maybe', s: { x: 1 } })).toEqual({
      n: 'five',
      b: 'maybe',
      s: { x: 1 },
    })
    expect(coerceToSchema({ type: 'number' }, '  ')).toBe('  ')
    expect(coerceToSchema(undefined, 'x')).toBe('x')
    expect(coerceToSchema({ type: 'object' }, 'text')).toBe('text')
  })
})

describe('example arguments', () => {
  it('builds a fitting example', () => {
    const schema = {
      type: 'object',
      properties: {
        a: { type: 'string' },
        b: { type: 'integer' },
        c: { type: 'array' },
        d: { enum: ['x', 'y'] },
        e: { type: 'boolean' },
        f: { type: 'weird' },
        g: { type: 'number' },
      },
    }
    expect(exampleFor(schema)).toEqual({
      a: 'text',
      b: 1,
      c: ['text'],
      d: 'x',
      e: true,
      f: null,
      g: 1.5,
    })
    expect(exampleFor('nope')).toBeNull()
  })
})

describe('reading calls', () => {
  it('reads name and arguments variants', () => {
    expect(rawCallFromValue({ name: 'a', arguments: { x: 1 } })?.call).toEqual({
      name: 'a',
      arguments: { x: 1 },
    })
    expect(rawCallFromValue({ tool: 'a', args: { x: 1 } })?.call.name).toBe('a')
    expect(
      rawCallFromValue({ function: { name: 'a', parameters: { x: 1 } } })?.call.arguments,
    ).toEqual({ x: 1 })
    expect(rawCallFromValue({ name: 'a' })?.call.arguments).toEqual({})
    expect(rawCallFromValue({ name: 'a', arguments: 'nope' })?.call.arguments).toEqual({})
    expect(rawCallFromValue({ nothing: 1 })).toBeUndefined()
    expect(rawCallFromValue('text')).toBeUndefined()
  })

  it('parses arguments sent as a JSON string', () => {
    const read = rawCallFromValue({ name: 'a', arguments: "{'x': 1}" })
    expect(read?.call.arguments).toEqual({ x: 1 })
    expect(read?.repairs).toEqual(['string-arguments', 'single-quotes'])
  })

  it('recovers calls that leaked into text, but not ordinary JSON', () => {
    const text =
      'Let me check.\n<tool_call>{"name": "lookup", "arguments": {"item": "pen",}}</tool_call>'
    const found = extractRawCalls(text, ['lookup'])
    expect(found.calls).toEqual([{ name: 'lookup', arguments: { item: 'pen' } }])
    expect(found.repairs).toEqual(['trailing-comma'])
    expect(extractRawCalls('{"name": "bob", "arguments": {}}', ['lookup']).calls).toEqual([])
    expect(extractRawCalls('{"name": "lookup"}', ['lookup']).calls).toEqual([])
    expect(extractRawCalls('{"name": "lookup", "arguments": {}', ['lookup']).calls).toEqual([])
    const nested = extractRawCalls('{"function": {"name": "lookup", "arguments": {}}}', ['lookup'])
    expect(nested.calls).toHaveLength(1)
  })
})
