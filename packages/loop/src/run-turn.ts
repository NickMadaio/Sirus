import {
  createEventSequencer,
  toSirusError,
  type RunTurn,
  type TurnEvent,
  type TurnEventPayload,
  type TurnInput,
  type TurnDeps,
  type TurnState,
} from '@sirus/contracts'
import { createContext, initialState, type LoopState, type TurnContext } from './context.js'
import { cancelled, outcomeFromError, stepCapped, type Outcome } from './outcome.js'
import { applySteering } from './steering.js'
import { runStep } from './step.js'

interface Finished {
  readonly state: LoopState
  readonly outcome: Outcome
}

type Payloads = AsyncGenerator<TurnEventPayload, Finished>

/** The steps, one after another, until something ends the turn. A throw becomes the outcome. */
async function* runSteps(ctx: TurnContext): Payloads {
  let state = initialState(ctx)
  try {
    for (;;) {
      const steering = yield* applySteering(ctx, state)
      state = steering.state
      if (steering.cancelled !== undefined)
        return { state, outcome: cancelled(state, steering.cancelled.reason) }
      if (ctx.deps.signal.aborted) return { state, outcome: cancelled(state) }
      if (state.stats.steps >= ctx.options.stepCap) {
        return { state, outcome: stepCapped(state, ctx.options.stepCap) }
      }
      const step = yield* runStep(ctx, state, state.stats.steps + 1)
      state = step.state
      if (step.outcome !== undefined) return { state, outcome: step.outcome }
    }
  } catch (error) {
    if (!ctx.deps.signal.aborted || toSirusError(error).code !== 'cancelled') {
      ctx.trace('error', { message: toSirusError(error).message })
    }
    const window = {
      model: ctx.input.model.name,
      numCtx: ctx.options.numCtx,
      firstMessage: ctx.input.history.length === 0,
    }
    return { state, outcome: outcomeFromError(error, state, window) }
  }
}

const TERMINAL: Readonly<Record<Outcome['ending'], TurnState>> = {
  answered: 'done',
  cancelled: 'cancelled',
  step_cap: 'failed',
  loop_detected: 'failed',
  denied: 'failed',
  failed: 'failed',
}

function* finish(ctx: TurnContext, { state, outcome }: Finished): Generator<TurnEventPayload> {
  const durationMs = Math.max(0, ctx.deps.clock.now() - ctx.startedAt)
  const stats = { ...state.stats, durationMs }
  ctx.trace('turn', { ending: outcome.ending, ...stats })
  if (outcome.error !== undefined) {
    yield { type: 'error', error: outcome.error.toData(), recoverable: false }
  }
  const couldNotDo = outcome.error === undefined ? [] : [outcome.error.message]
  const result = {
    summary: outcome.summary,
    artifactIds: [],
    sources: [],
    assumptions: [],
    couldNotDo,
    ending: outcome.ending,
    stats,
  }
  yield { type: 'final', result }
  yield { type: 'turn.state', state: TERMINAL[outcome.ending] }
}

async function* payloads(input: TurnInput, deps: TurnDeps): AsyncGenerator<TurnEventPayload> {
  const ctx = createContext(input, deps)
  yield {
    type: 'turn.started',
    mode: input.mode,
    model: input.model,
    text: input.text,
    ...(input.projectId === undefined ? {} : { projectId: input.projectId }),
    ...(input.userSkill === undefined ? {} : { userSkill: input.userSkill }),
    ...(input.permissionMode === undefined ? {} : { permissionMode: input.permissionMode }),
  }
  yield { type: 'turn.state', state: 'working' }
  yield* finish(ctx, yield* runSteps(ctx))
}

/**
 * Run one turn: the agent loop. Yields `turn.started` first and a terminal
 * `turn.state` last, with exactly one `final` between; failures become `error`
 * and `final` events rather than exceptions.
 */
export const runTurn: RunTurn = async function* (input, deps): AsyncGenerator<TurnEvent> {
  const stamp = createEventSequencer({
    turnId: input.turnId,
    clock: deps.clock,
    ...(input.parentId === undefined ? {} : { parentId: input.parentId }),
  })
  for await (const payload of payloads(input, deps)) yield stamp(payload)
}
