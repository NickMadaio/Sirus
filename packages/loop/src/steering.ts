import type { TurnCommand, TurnEventPayload } from '@sirus/contracts'
import { withMessages, type LoopState, type TurnContext } from './context.js'

export const PAUSE_POLL_MS = 25

export interface SteeringResult {
  readonly state: LoopState
  /** Set when a cancel command (or an abort while paused) ended the turn. */
  readonly cancelled?: { readonly reason?: string }
}

type Steering = AsyncGenerator<TurnEventPayload, SteeringResult>

/** Wait a while; resolves early when `signal` aborts. */
function pause(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(done, ms)
    function done(): void {
      clearTimeout(timer)
      signal.removeEventListener('abort', done)
      resolve()
    }
    signal.addEventListener('abort', done, { once: true })
  })
}

const userNote = (text: string) => ({ role: 'user' as const, content: text })

function planEditEvent(command: Extract<TurnCommand, { type: 'plan.edit' }>): TurnEventPayload[] {
  if (command.steps === undefined) return []
  const plan = { steps: command.steps, risk: 'low' as const, waitsForApproval: false }
  return [{ type: 'plan.updated', plan }]
}

function planEditText(command: Extract<TurnCommand, { type: 'plan.edit' }>): string {
  const steps = (command.steps ?? []).map((step) => `${step.title} (${step.status})`).join('; ')
  const parts = [command.instruction, steps === '' ? undefined : `Remaining steps: ${steps}`]
  return `The user edited the plan. ${parts.filter((part) => part !== undefined).join(' ')}`
}

/**
 * Apply queued commands at a step boundary: steering text becomes a user
 * message, a plan edit becomes a `plan.updated` event plus a message, and
 * `cancel` ends the turn. Pause (or takeover) holds here until resume or
 * cancel. Answers and approval decisions arrive through `deps.ask`, not here.
 */
export async function* applySteering(ctx: TurnContext, state: LoopState): Steering {
  const inbox = ctx.deps.inbox
  if (inbox === undefined) return { state }
  let current = state
  let held = false
  let queue = inbox.drain()
  for (;;) {
    for (const command of queue) {
      if (command.type === 'cancel') {
        return {
          state: current,
          cancelled: command.reason === undefined ? {} : { reason: command.reason },
        }
      }
      const was: boolean = held
      held = nextHeld(held, command)
      if (held !== was) {
        yield { type: 'turn.state', state: held ? 'paused' : 'working' }
      }
      if (command.type === 'message') current = withMessages(current, [userNote(command.text)])
      if (command.type === 'plan.edit') {
        yield* planEditEvent(command)
        current = withMessages(current, [userNote(planEditText(command))])
      }
    }
    if (!held) return { state: current }
    await pause(PAUSE_POLL_MS, ctx.deps.signal)
    if (ctx.deps.signal.aborted) return { state: current, cancelled: {} }
    queue = inbox.drain()
  }
}

function nextHeld(held: boolean, command: TurnCommand): boolean {
  if (command.type === 'pause' || command.type === 'takeover.begin') return true
  if (command.type === 'resume' || command.type === 'takeover.end') return false
  return held
}
