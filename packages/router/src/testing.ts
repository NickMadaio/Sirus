/** Fakes for the router's tests. For tests only; never imported by product code. */
import {
  SirusError,
  createFixedClock,
  createSequentialIdGen,
  createEventSequencer,
  createToolRegistry,
  nullTraceSink,
  type Answer,
  type AskRequest,
  type AskResponse,
  type ChatRequest,
  type LoadedModel,
  type ModelInfo,
  type ModelProfile,
  type ModelProvider,
  type ProviderChunk,
  type RunTurn,
  type TurnDeps,
  type TurnEventPayload,
  type TurnInput,
} from '@sirus/contracts'
import { sampleProfile } from '@sirus/contracts/testing'

const GB = 1_000_000_000

export function info(name: string, patch: Partial<ModelInfo> = {}): ModelInfo {
  return { name, digest: `sha256-${name}`, sizeBytes: 3 * GB, parameterSize: '4B', ...patch }
}

export function loaded(name: string, contextLength = 16_384): LoadedModel {
  return {
    name,
    digest: `sha256-${name}`,
    sizeBytes: 3 * GB,
    vramBytes: 3 * GB,
    contextLength,
    expiresAt: '2026-12-09T12:00:00.000Z',
  }
}

export const profile = (name: string, patch: Partial<ModelProfile> = {}): ModelProfile =>
  sampleProfile({ model: name, digest: `sha256-${name}`, ...patch })

export const profilesOf = (
  ...entries: readonly ModelProfile[]
): ReadonlyMap<string, ModelProfile> => new Map(entries.map((entry) => [entry.model, entry]))

const DONE: ProviderChunk = {
  type: 'done',
  stats: {
    loadDurationMs: 0,
    promptTokens: 1,
    evalTokens: 1,
    totalDurationMs: 1,
    doneReason: 'stop',
  },
}

export type FakeReply = string | { readonly throws: SirusError } | { readonly hang: true }

export interface FakeProvider extends ModelProvider {
  requests(): readonly ChatRequest[]
}

/** A provider that answers each chat with the next reply: text, a thrown error, or a hang. */
export function fakeProvider(replies: readonly FakeReply[]): FakeProvider {
  let seen: readonly ChatRequest[] = []
  async function* chat(request: ChatRequest, signal: AbortSignal): AsyncGenerator<ProviderChunk> {
    const reply = replies[seen.length]
    seen = [...seen, request]
    if (reply === undefined) throw new SirusError('internal', 'no scripted reply')
    if (typeof reply === 'object' && 'throws' in reply) throw reply.throws
    if (typeof reply === 'object') {
      await new Promise<void>((resolve) => {
        signal.addEventListener('abort', () => {
          resolve()
        })
      })
      throw new SirusError('cancelled', 'aborted')
    }
    yield { type: 'content', delta: reply }
    yield DONE
  }
  return {
    id: 'fake',
    kind: 'ollama',
    chat,
    requests: () => seen,
    listModels: () => Promise.resolve([]),
    loadedModels: () => Promise.resolve([]),
    showModel: () => Promise.reject(new SirusError('model_not_found', 'none')),
  }
}

export function turnInput(patch: Partial<TurnInput> = {}): TurnInput {
  return {
    turnId: 'turn_1',
    mode: 'work',
    cwd: '/w',
    model: { provider: 'fake', name: 'small:4b' },
    history: [],
    text: 'do the thing',
    ...patch,
  }
}

export type AnswerScript = (request: AskRequest) => AskResponse | Promise<AskResponse>

/** An answer to a question: a choice by id, as the user. */
export const choose =
  (choiceId: string): AnswerScript =>
  (request) => {
    if (request.kind !== 'question') throw new Error('expected a question')
    const answer: Answer = { questionId: request.question.id, choiceId, source: 'user' }
    return { kind: 'answer', answer }
  }

export interface AskLog {
  readonly asked: readonly AskRequest[]
}

export function turnDeps(script: AnswerScript = choose('keep'), signal?: AbortSignal) {
  let asked: readonly AskRequest[] = []
  const deps: TurnDeps = {
    provider: fakeProvider([]),
    tools: createToolRegistry([]),
    profile: profile('small:4b'),
    trace: nullTraceSink,
    clock: createFixedClock(Date.parse('2026-12-09T10:00:00.000Z'), 10),
    idGen: createSequentialIdGen(),
    ask: (request) => {
      asked = [...asked, request]
      return Promise.resolve(script(request))
    },
    signal: signal ?? new AbortController().signal,
  }
  return { deps, log: (): readonly AskRequest[] => asked }
}

/**
 * A `RunTurn` that plays scripted payloads. Each call to it takes the next script, wraps it in
 * `turn.started` ... `final` ... terminal `turn.state` the way the loop does, and records the
 * input it was called with.
 */
export function scriptedRun(scripts: readonly (readonly TurnEventPayload[])[]) {
  let calls: readonly TurnInput[] = []
  const run: RunTurn = async function* (input, deps) {
    const script = scripts[calls.length] ?? []
    calls = [...calls, input]
    const stamp = createEventSequencer({ turnId: input.turnId, clock: deps.clock })
    yield stamp({ type: 'turn.started', mode: input.mode, model: input.model, text: input.text })
    yield stamp({ type: 'turn.state', state: 'working' })
    for (const payload of script) {
      await Promise.resolve()
      yield stamp(payload)
    }
  }
  return { run, calls: (): readonly TurnInput[] => calls }
}

const ZERO = { steps: 0, toolCalls: 0, repairs: 0, promptTokens: 0, evalTokens: 0, durationMs: 0 }

/** The payloads that end a turn the way the loop does. */
export function ending(
  ending: 'answered' | 'failed' | 'step_cap' | 'loop_detected' | 'cancelled',
  summary = 'ok',
): readonly TurnEventPayload[] {
  const result = {
    summary,
    artifactIds: [],
    sources: [],
    assumptions: [],
    couldNotDo: [],
    ending,
    stats: ZERO,
  }
  const state = ending === 'answered' ? 'done' : ending === 'cancelled' ? 'cancelled' : 'failed'
  return [
    { type: 'final', result },
    { type: 'turn.state', state },
  ]
}

let stepCounter = 0

/** `count` finished steps, each with an id no other call of this helper has used. */
export function stepPayloads(count: number): readonly TurnEventPayload[] {
  return Array.from({ length: count }, (): readonly TurnEventPayload[] => {
    stepCounter += 1
    const stepId = `step_${String(stepCounter)}`
    return [
      { type: 'step.started', stepId, title: 'Step' },
      { type: 'step.finished', stepId, status: 'done' },
    ]
  }).flat()
}
