import { createMemoryTraceSink, type Ask, type AskResponse } from '@sirus/contracts'
import { runTool } from '@sirus/loop'
import { describe, expect, it } from 'vitest'
import type { Assembly } from './assemble.js'
import type { TurnTarget } from './target.js'
import { createUseComputerTool } from './use-computer.js'
import { modelInfo } from './testing/models.js'

const STRONG = modelInfo('m:9b', { parameterSize: '9B', sizeBytes: 6_000_000_000 })
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/** A card is put to the user: it waits `waitMs`, as a person would. */
const slowUser =
  (waitMs: number): Ask =>
  async () => {
    await sleep(waitMs)
    return { kind: 'verdict' } as unknown as AskResponse
  }

function tool(options: {
  readonly timeoutMs: number
  readonly cardMs: number
  readonly workMs: number
}) {
  const assembly = {
    provider: { id: 'p' },
    idGen: { next: () => 'turn_sub' },
    provenance: { begin: () => undefined, end: () => undefined },
    trace: createMemoryTraceSink(),
    clock: { now: () => 0 },
    kit: {
      computer: {
        permissions: () =>
          Promise.resolve({ status: 'checked', accessibility: true, screenRecording: true }),
        // The computer tools ask through the ask they are prepared with.
        prepare: () => Promise.resolve([]),
      },
    },
    runTurn: (_turn: unknown, deps: { ask: Ask; signal: AbortSignal }) =>
      (async function* () {
        await deps.ask({ kind: 'question' } as never, deps.signal)
        await sleep(options.workMs)
        yield { type: 'final', result: { ending: 'answered', summary: 'looked' } }
      })(),
  } as unknown as Assembly
  return createUseComputerTool({
    assembly,
    scoped: { policy: undefined } as never,
    permissionMode: 'smart',
    ask: slowUser(options.cardMs),
    note: () => undefined,
    targetInput: {} as never,
    view: undefined,
    roles: undefined,
    parent: { turnId: 'turn_p', cwd: '/', text: 'look at Mail' },
    parentTarget: () => ({ info: STRONG, profile: { tier: 'small' }, numCtx: 4096 }) as TurnTarget,
    timeoutMs: options.timeoutMs,
  })
}

const run = (definition: ReturnType<typeof tool>) =>
  runTool({
    tool: definition,
    input: { request: 'look at Mail' },
    callId: 'c1',
    turnId: 't1',
    cwd: '/',
    trace: createMemoryTraceSink(),
    signal: new AbortController().signal,
  })

describe('use_computer and its time limit', () => {
  it('does not time out while a card inside it waits on the user', async () => {
    const result = await run(tool({ timeoutMs: 150, cardMs: 500, workMs: 20 }))
    expect(result.status).toBe('error')
    // It ran to the end: the hand-off failed only because the stub made no tool call.
    expect(result.result.ok ? '' : result.result.error.code).not.toBe('timeout')
  })

  it('still times out when the work itself takes too long', async () => {
    const result = await run(tool({ timeoutMs: 100, cardMs: 10, workMs: 500 }))
    expect(result.result.ok ? '' : result.result.error.code).toBe('timeout')
  })
})
