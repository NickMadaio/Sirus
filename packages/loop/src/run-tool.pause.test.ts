import { createMemoryTraceSink, defineTool, toolOk } from '@sirus/contracts'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { runTool } from './run-tool.js'

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

function toolThat(body: (pause: () => () => void) => Promise<void>, timeoutMs: number) {
  return defineTool({
    name: 'waiter',
    description: 'Waits.',
    inputSchema: z.object({}),
    tier: 'auto',
    sideEffects: 'none',
    timeoutMs,
    run: async (_input, ctx) => {
      await body(() => ctx.pauseTimeout?.() ?? (() => undefined))
      return toolOk('done')
    },
  })
}

const run = (tool: ReturnType<typeof toolThat>) =>
  runTool({
    tool,
    input: {},
    callId: 'c1',
    turnId: 't1',
    cwd: '/',
    trace: createMemoryTraceSink(),
    signal: new AbortController().signal,
  })

describe('a tool waiting on the user', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('is not timed out while paused, and gets the rest of its time after', async () => {
    const tool = toolThat(async (pause) => {
      await sleep(400)
      const resume = pause()
      await sleep(10_000)
      resume()
      await sleep(400)
    }, 1000)
    const running = run(tool)
    await vi.advanceTimersByTimeAsync(11_000)
    expect(await running).toMatchObject({ status: 'ok' })
  })

  it('still times out when the work after the wait is too long', async () => {
    const tool = toolThat(async (pause) => {
      await sleep(400)
      const resume = pause()
      await sleep(5000)
      resume()
      await sleep(5000)
    }, 1000)
    const running = run(tool)
    await vi.advanceTimersByTimeAsync(12_000)
    expect(await running).toMatchObject({ status: 'error' })
  })

  it('counts nested waits, and resuming twice does no harm', async () => {
    const tool = toolThat(async (pause) => {
      const a = pause()
      const b = pause()
      await sleep(5000)
      a()
      a()
      await sleep(5000)
      b()
      await sleep(500)
    }, 1000)
    const running = run(tool)
    await vi.advanceTimersByTimeAsync(11_000)
    expect(await running).toMatchObject({ status: 'ok' })
  })
})
