import {
  checkTurnStream,
  createFixedClock,
  createMemoryTraceSink,
  createSequentialIdGen,
  createToolRegistry,
  type Ask,
  type AskRequest,
  type AskResponse,
  type CallMode,
  type MemoryTraceSink,
  type ModelProfile,
  type TurnCommand,
  type TurnDeps,
  type TurnEvent,
  type TurnEventOf,
  type TurnInput,
  type TurnOptions,
} from '@sirus/contracts'
import { sampleProfile } from '@sirus/contracts/testing'
import { runTurn } from './run-turn.js'
import { createFakeTools, type FakeFs } from './fake-tools.testing.js'
import {
  createScriptedProvider,
  type ScriptedProvider,
  type ScriptedReply,
} from './fake-provider.testing.js'

export interface HarnessOptions {
  readonly mode?: CallMode
  readonly profile?: Partial<ModelProfile>
  readonly script: readonly ScriptedReply[]
  readonly ask?: (request: AskRequest) => AskResponse
  readonly inbox?: () => readonly TurnCommand[]
  readonly signal?: AbortSignal
  readonly options?: TurnOptions
  /** Fields of the turn input to set (the user skill, the text the model reads). */
  readonly input?: Partial<TurnInput>
  readonly deps?: Partial<TurnDeps>
}

export interface Harness {
  readonly provider: ScriptedProvider
  readonly trace: MemoryTraceSink
  readonly fs: FakeFs
  readonly asked: () => readonly AskRequest[]
  /** Runs the turn and checks the stream rules before returning the events. */
  run(): Promise<readonly TurnEvent[]>
}

export const approveAll: (request: AskRequest) => AskResponse = (request) => {
  if (request.kind !== 'approval') throw new Error('expected an approval')
  const { id, items } = request.request
  const itemVerdicts = items.map((item) => ({ itemId: item.id, approved: true }))
  return {
    kind: 'verdict',
    verdict: { requestId: id, decision: 'approve_all', itemVerdicts, source: 'user' },
  }
}

export const denyAll =
  (note?: string) =>
  (request: AskRequest): AskResponse => {
    if (request.kind !== 'approval') throw new Error('expected an approval')
    const { id, items } = request.request
    const itemVerdicts = items.map((item) => ({ itemId: item.id, approved: false }))
    const verdict = {
      requestId: id,
      decision: 'deny_all' as const,
      itemVerdicts,
      source: 'user' as const,
    }
    return { kind: 'verdict', verdict: note === undefined ? verdict : { ...verdict, note } }
  }

/** Approve only the items at these indexes. */
export const approveOnly =
  (indexes: readonly number[]) =>
  (request: AskRequest): AskResponse => {
    if (request.kind !== 'approval') throw new Error('expected an approval')
    const { id, items } = request.request
    const itemVerdicts = items.map((item, index) => ({
      itemId: item.id,
      approved: indexes.includes(index),
    }))
    return {
      kind: 'verdict',
      verdict: { requestId: id, decision: 'partial', itemVerdicts, source: 'user' },
    }
  }

export function createHarness(config: HarnessOptions): Harness {
  const provider = createScriptedProvider(config.script)
  const trace = createMemoryTraceSink()
  const { tools, fs } = createFakeTools()
  let asked: readonly AskRequest[] = []
  const ask: Ask = (request) => {
    asked = [...asked, request]
    if (config.ask === undefined) return Promise.reject(new Error('unexpected ask'))
    return Promise.resolve(config.ask(request))
  }
  const profile = sampleProfile({ callMode: config.mode ?? 'native', ...config.profile })
  const input: TurnInput = {
    turnId: 'turn_1',
    mode: 'work',
    cwd: '/work',
    model: { provider: 'fake', name: 'fake:1b' },
    history: [],
    text: 'go',
    ...(config.options === undefined ? {} : { options: config.options }),
    ...config.input,
  }
  const deps: TurnDeps = {
    provider,
    tools: createToolRegistry(tools),
    profile,
    trace,
    clock: createFixedClock(Date.UTC(2026, 11, 9), 1),
    idGen: createSequentialIdGen(),
    ask,
    signal: config.signal ?? new AbortController().signal,
    ...(config.inbox === undefined ? {} : { inbox: { drain: config.inbox } }),
    ...config.deps,
  }
  return {
    provider,
    trace,
    fs,
    asked: () => asked,
    run: async () => {
      const events: TurnEvent[] = []
      for await (const event of runTurn(input, deps)) events.push(event)
      const problems = checkTurnStream(events)
      if (problems.length > 0) throw new Error(`stream problems: ${problems.join('; ')}`)
      return events
    },
  }
}

export const typesOf = (events: readonly TurnEvent[]): readonly string[] =>
  events.map((event) => event.type)

export function finalOf(events: readonly TurnEvent[]) {
  const final = events.find((event) => event.type === 'final')
  if (final?.type !== 'final') throw new Error('no final event')
  return final.result
}

export function resultsOf(events: readonly TurnEvent[]): readonly TurnEventOf<'tool.result'>[] {
  return events.flatMap((event) => (event.type === 'tool.result' ? [event] : []))
}

/** The stats carried by the `final` event. */
export function statsOf(events: readonly TurnEvent[]) {
  return finalOf(events).stats
}
