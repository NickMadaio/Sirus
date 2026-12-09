import { createFixedClock } from '@sirus/contracts'
import { describe, expect, it } from 'vitest'
import { createDemoRegistry, createDemoTools } from './demo-tools.js'

const ctx = (name: string) => ({
  signal: new AbortController().signal,
  turnId: 't',
  callId: name,
  cwd: '/work',
  trace: { write: () => undefined, flush: () => Promise.resolve() },
})

function tool(name: string) {
  const found = createDemoTools(createFixedClock(Date.parse('2026-12-09T10:00:00.000Z'))).find(
    (candidate) => candidate.spec.name === name,
  )
  if (found === undefined) throw new Error(`no tool ${name}`)
  return found
}

describe('demo tools', () => {
  it('offers exactly three side-effect-free, auto-run tools', () => {
    const registry = createDemoRegistry(createFixedClock(0))
    expect(registry.list().map((t) => t.spec.name)).toEqual(['get_time', 'calculate', 'echo_note'])
    for (const t of registry.list()) {
      expect(t.sideEffects).toBe('none')
      expect(t.tier).toBe('auto')
    }
  })

  it('get_time reads the injected clock', async () => {
    expect(await tool('get_time').run({}, ctx('a'))).toMatchObject({
      ok: true,
      content: '2026-12-09T10:00:00.000Z',
    })
  })

  it('calculate evaluates arithmetic and reports bad input as a tool error', async () => {
    expect(await tool('calculate').run({ expr: '17*23' }, ctx('a'))).toMatchObject({
      ok: true,
      content: '391',
    })
    expect(await tool('calculate').run({ expr: '1/0' }, ctx('a'))).toMatchObject({
      ok: false,
      error: { code: 'tool_failed' },
    })
  })

  it('echo_note returns the text', async () => {
    expect(await tool('echo_note').run({ text: 'hello' }, ctx('a'))).toMatchObject({
      ok: true,
      content: 'hello',
    })
  })
})
