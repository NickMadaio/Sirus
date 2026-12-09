import { describe, expect, it } from 'vitest'
import { createSequentialIdGen, nullTraceSink, type ToolContext } from '@sirus/contracts'
import {
  DELEGATE_STEP_CAP,
  DelegateInputSchema,
  MAX_DELEGATE_DEPTH,
  buildBrief,
  createDelegateTool,
  createSubtaskBus,
  type DelegateDeps,
  type SubTaskOutcome,
  type SubTaskRequest,
} from './delegate.js'

const ctx = (): ToolContext => ({
  signal: new AbortController().signal,
  turnId: 'turn_1',
  callId: 'call_1',
  cwd: '/w',
  trace: nullTraceSink,
})

function setup(outcome: SubTaskOutcome | Error, patch: Partial<DelegateDeps> = {}) {
  const bus = createSubtaskBus()
  let requests: readonly SubTaskRequest[] = []
  const deps: DelegateDeps = {
    depth: 0,
    bus,
    idGen: createSequentialIdGen(),
    parentRequest: 'Plan my trip\nand check   the weather',
    prepare: (request) => {
      requests = [...requests, request]
      return Promise.resolve({
        model: { provider: 'fake', name: 'small:4b' },
        run: () => (outcome instanceof Error ? Promise.reject(outcome) : Promise.resolve(outcome)),
      })
    },
    ...patch,
  }
  return { tool: createDelegateTool(deps), bus, requests: () => requests }
}

describe('delegate', () => {
  it('runs a capped sub-task and returns its result as untrusted output, with subtask events', async () => {
    const { tool, bus, requests } = setup({ state: 'done', summary: 'It will rain.' })
    const result = await tool.run({ task: 'Check the weather in Lisbon', role: 'small' }, ctx())
    expect(result).toMatchObject({ ok: true, untrusted: true })
    expect(result.content).toContain('It will rain.')
    expect(requests()[0]).toMatchObject({ role: 'small', stepCap: DELEGATE_STEP_CAP })
    expect(DELEGATE_STEP_CAP).toBe(8)
    expect(bus.drain()).toEqual([
      {
        type: 'subtask.started',
        subtaskId: 'subtask_1',
        title: 'Check the weather in Lisbon',
        model: { provider: 'fake', name: 'small:4b' },
      },
      { type: 'subtask.finished', subtaskId: 'subtask_1', state: 'done', summary: 'It will rain.' },
    ])
    expect(bus.drain()).toEqual([])
  })

  it('is refused at depth 1: a sub-agent cannot delegate', async () => {
    expect(MAX_DELEGATE_DEPTH).toBe(1)
    const { tool, bus, requests } = setup({ state: 'done', summary: 'x' }, { depth: 1 })
    const result = await tool.run({ task: 'again' }, ctx())
    expect(result).toMatchObject({ ok: false, error: { code: 'policy_denied' } })
    expect(requests()).toHaveLength(0)
    expect(bus.drain()).toEqual([])
  })

  it('reports an unfinished sub-task as an error that is still untrusted', async () => {
    const { tool, bus } = setup({ state: 'failed', summary: 'ran out of steps' })
    const result = await tool.run({ task: 'dig' }, ctx())
    expect(result).toMatchObject({ ok: false, untrusted: true, error: { code: 'tool_failed' } })
    expect(bus.drain().at(-1)).toMatchObject({ type: 'subtask.finished', state: 'failed' })
  })

  it('turns a throw from the run into a failed sub-task', async () => {
    const { tool, bus } = setup(new Error('boom'))
    const result = await tool.run({ task: 'dig' }, ctx())
    expect(result.ok).toBe(false)
    expect(bus.drain().at(-1)).toMatchObject({ state: 'failed', summary: 'Error: boom' })
  })

  it('reports a sub-agent that could not start, without any subtask event', async () => {
    const { tool, bus } = setup(new Error('x'), {
      prepare: () => Promise.reject(new Error('no model')),
    })
    const result = await tool.run({ task: 'dig' }, ctx())
    expect(result).toMatchObject({ ok: false, error: { code: 'tool_failed' } })
    expect(bus.drain()).toEqual([])
  })

  it('has a spec the model can call: a task, and an optional role', () => {
    const { tool } = setup({ state: 'done', summary: 'x' })
    expect(tool.spec.name).toBe('delegate')
    expect(tool.spec.parameters).toMatchObject({ required: ['task'] })
    expect(DelegateInputSchema.safeParse({ task: '  ' }).success).toBe(false)
    expect(DelegateInputSchema.safeParse({ task: 'x', role: 'giant' }).success).toBe(false)
  })
})

describe('buildBrief', () => {
  it('condenses the overall request and states the task', () => {
    const brief = buildBrief(`Plan my trip\n${'and more '.repeat(100)}`, 'Find hotels')
    expect(brief).toContain("The user's overall request: Plan my trip and more")
    expect(brief).toContain('Your task: Find hotels')
    expect(brief.length).toBeLessThan(900)
  })
})
