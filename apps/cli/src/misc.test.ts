import { describe, expect, it } from 'vitest'
import { CliFailure, parseCliInput } from './cli-failure.js'
import { createDefaultProfile } from './default-profile.js'
import { formatBytes } from './format-bytes.js'
import { ModeSchema, NumCtxSchema } from './options.js'
import { compactArgs, formatDuration, indent, plural } from './render/format.js'
import { fetchRuntimeVersion } from './runtime-version.js'
import { formatTable } from './table.js'
import { modelInfo } from './testing/fakes.js'
import { ModelProfileSchema } from '@sirus/contracts'

describe('small helpers', () => {
  it('formats sizes, durations, counts and tables', () => {
    expect(formatBytes(2_500_000_000)).toBe('2.5 GB')
    expect(formatBytes(800_000_000)).toBe('800 MB')
    expect(formatDuration(12)).toBe('12 ms')
    expect(formatDuration(1500)).toBe('1.5 s')
    expect(plural(1, 'step')).toBe('1 step')
    expect(plural(2, 'tool call')).toBe('2 tool calls')
    expect(plural(0, 'repair')).toBe('0 repairs')
    expect(indent('a\nb', '> ')).toBe('> a\n> b')
    expect(compactArgs({ a: 1 })).toBe('{"a":1}')
    expect(formatTable(['A', 'BB'], [['xxx', 'y']])).toBe('A    BB\nxxx  y')
  })

  it('parses options and reports every problem', () => {
    expect(NumCtxSchema.parse('4096')).toBe(4096)
    expect(ModeSchema.parse('chat')).toBe('chatOnly')
    expect(ModeSchema.parse('json')).toBe('json')
    expect(() => parseCliInput(NumCtxSchema, 'x', 'option')).toThrow(CliFailure)
    expect(() => parseCliInput(NumCtxSchema, 'x', 'option')).toThrow(/^Invalid option/)
  })

  it('builds a default profile that is valid, cautious, and never claims to be measured', () => {
    const profile = createDefaultProfile({
      info: modelInfo('qwen:4b'),
      runtimeId: 'ollama',
      runtimeKind: 'ollama',
      probedAtMs: Date.parse('2026-12-09T10:00:00.000Z'),
    })
    expect(ModelProfileSchema.safeParse(profile).success).toBe(true)
    expect(profile).toMatchObject({ callMode: 'json', tier: 'small', toolBudget: 4 })
    expect(profile.notes[0]).toContain('not been probed')
  })
})

describe('fetchRuntimeVersion', () => {
  const ollama = { kind: 'ollama', baseUrl: 'http://h:1' } as const
  it('reads the version Ollama reports', async () => {
    const fetchFn = (url: string) => {
      expect(url).toBe('http://h:1/api/version')
      return Promise.resolve(new Response(JSON.stringify({ version: '0.5.1' })))
    }
    expect(await fetchRuntimeVersion(ollama, fetchFn)).toBe('0.5.1')
  })

  it('says unknown when it cannot tell', async () => {
    expect(await fetchRuntimeVersion(ollama, () => Promise.reject(new Error('down')))).toBe(
      'unknown',
    )
    expect(
      await fetchRuntimeVersion(ollama, () => Promise.resolve(new Response('', { status: 500 }))),
    ).toBe('unknown')
    expect(await fetchRuntimeVersion(ollama, () => Promise.resolve(new Response('{}')))).toBe(
      'unknown',
    )
    const never = () => Promise.reject(new Error('should not be called'))
    expect(await fetchRuntimeVersion({ kind: 'openai', baseUrl: 'http://h' }, never)).toBe(
      'unknown',
    )
  })

  it('passes the abort signal on', async () => {
    const controller = new AbortController()
    let seen: AbortSignal | null | undefined
    await fetchRuntimeVersion(
      ollama,
      (_url, init) => {
        seen = init?.signal
        return Promise.resolve(new Response('{}'))
      },
      controller.signal,
    )
    expect(seen).toBe(controller.signal)
  })
})
