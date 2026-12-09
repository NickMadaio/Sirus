import { describe, expect, it } from 'vitest'
import { createFixedClock, type TurnEventPayload } from '@sirus/contracts'
import { sampleProfile } from '@sirus/contracts/testing'
import type { RouterModel } from '@sirus/router'
import type { Routing } from './routing.js'
import type { SessionRecord } from './session-store.js'
import { createSideChannel } from './side-channel.js'
import type { TurnTarget } from './target.js'
import {
  compactForTurn,
  compactionSettings,
  historyFor,
  type TurnCompactionInput,
} from './turn-compaction.js'
import { scriptedProvider, say } from './testing/harness.js'
import { modelInfo } from './testing/models.js'

const clock = createFixedClock(Date.parse('2026-12-09T10:00:00.000Z'), 1)
const trace = {
  write: () => undefined,
  flush: () => Promise.resolve(),
  close: () => Promise.resolve(),
}

const history = Array.from({ length: 20 }, (_, i) => [
  { role: 'user' as const, content: `question ${String(i + 1)} ${'x'.repeat(200)}` },
  { role: 'assistant' as const, content: `answer ${String(i + 1)}` },
]).flat()

const session: SessionRecord = {
  id: 'sess_1',
  title: 't',
  projectId: 'Inbox',
  createdAt: '2026-12-09T09:00:00.000Z',
  updatedAt: '2026-12-09T09:00:00.000Z',
  history,
  turnIds: Array.from({ length: 20 }, (_, i) => `t${String(i)}`),
}

function target(numCtx: number, thinking: 'none' | 'optional' = 'none'): TurnTarget {
  return {
    info: modelInfo('turn:7b'),
    numCtx,
    profile: sampleProfile({ model: 'turn:7b', thinking }),
    measured: true,
    coldLoad: false,
    keepAlive: 1800,
    notice: undefined,
  }
}

function routing(small: RouterModel | undefined): Routing {
  return {
    routerModel: () => small,
    view: () => Promise.resolve({ roster: [], loaded: [], profiles: new Map() }),
  } as unknown as Routing
}

function input(extra: Partial<TurnCompactionInput>): TurnCompactionInput {
  const provider = scriptedProvider({
    script: Array.from({ length: 8 }, () => say('SUMMARY OF THE EARLIER CHAT')),
  })
  return {
    assembly: { provider, clock, trace },
    routing: routing(undefined),
    settings: { enabled: true, threshold: 0.7, keepTurns: 6 },
    notes: undefined,
    turnId: 'turn_1',
    session,
    text: 'next question',
    target: target(1500),
    pinnedText: 'skill prompt',
    side: createSideChannel(),
    signal: new AbortController().signal,
    ...extra,
  }
}

function emitted(side = createSideChannel()) {
  let events: readonly TurnEventPayload[] = []
  side.attach((event) => {
    events = [...events, event]
  })
  return { side, events: () => events }
}

describe('compactionSettings', () => {
  const base = {
    runtime: { kind: 'ollama', baseUrl: 'http://x' },
    dataDir: '/d',
    workspaceRoots: ['/w'],
  }
  it('is on at 70% keeping six turns, and follows the config', () => {
    const config = base as unknown as Parameters<typeof compactionSettings>[0]
    expect(compactionSettings(config)).toEqual({ enabled: true, threshold: 0.7, keepTurns: 6 })
    const custom = { ...config, compaction: { enabled: false, threshold: 0.5, keepTurns: 3 } }
    expect(compactionSettings(custom)).toEqual({ enabled: false, threshold: 0.5, keepTurns: 3 })
  })
})

describe('compactForTurn', () => {
  it('leaves a short chat alone and says nothing', async () => {
    const out = emitted()
    const result = await compactForTurn(input({ target: target(100_000), side: out.side }))
    expect(result).toMatchObject({ history, compacted: false })
    expect(out.events()).toEqual([])
  })

  it('does nothing when it is switched off', async () => {
    const settings = { enabled: false, threshold: 0.7, keepTurns: 6 }
    const result = await compactForTurn(input({ settings }))
    expect(result.compacted).toBe(false)
  })

  it('summarizes with the turn model, as loaded, when no small model is loaded', async () => {
    const provider = scriptedProvider({
      script: Array.from({ length: 8 }, () => say('SUMMARY OF THE EARLIER CHAT')),
    })
    const out = emitted()
    const result = await compactForTurn(
      input({ assembly: { provider, clock, trace }, side: out.side }),
    )
    expect(result.compacted).toBe(true)
    const request = provider.requests()[0]
    expect(request).toMatchObject({ model: 'turn:7b', numCtx: 1500, keepAlive: 1800 })
    expect('think' in (request ?? {})).toBe(false)
    expect(out.events()).toMatchObject([{ type: 'context.compacted', numCtx: 1500, turnsFrom: 1 }])
  })

  it('prefers the loaded small model, at its own context and keep-alive', async () => {
    const provider = scriptedProvider({
      script: Array.from({ length: 8 }, () => say('SUMMARY OF THE EARLIER CHAT')),
    })
    const small: RouterModel = {
      provider,
      model: 'small:4b',
      numCtx: 16384,
      keepAlive: 5000,
      think: false,
    }
    await compactForTurn(input({ assembly: { provider, clock, trace }, routing: routing(small) }))
    expect(provider.requests()[0]).toMatchObject({
      model: 'small:4b',
      numCtx: 16384,
      keepAlive: 5000,
      think: false,
    })
  })

  it('keeps the history when the summary call fails', async () => {
    const provider = scriptedProvider({ script: [] })
    const out = emitted()
    const result = await compactForTurn(
      input({ assembly: { provider, clock, trace }, side: out.side }),
    )
    expect(result).toMatchObject({ history, compacted: false })
    expect(out.events()).toEqual([])
  })

  it('records the compaction in the trace', async () => {
    const written: unknown[] = []
    const spy = { ...trace, write: (entry: unknown) => void written.push(entry) }
    const provider = scriptedProvider({
      script: Array.from({ length: 8 }, () => say('SUMMARY OF THE EARLIER CHAT')),
    })
    await compactForTurn(input({ assembly: { provider, clock, trace: spy } }))
    expect(written).toMatchObject([{ kind: 'guard', data: { kind: 'compaction', turnsFrom: 1 } }])
  })
})

describe('historyFor', () => {
  const refit = (): Promise<readonly never[]> => Promise.resolve([])
  it('keeps the history for a model with as much room, and refits it for one with less', async () => {
    expect(await historyFor(target(2000), 1500, history, refit)).toBe(history)
    expect(await historyFor(target(1500), 1500, history, refit)).toBe(history)
    expect(await historyFor(target(1000), 1500, history, refit)).toEqual([])
  })
})
