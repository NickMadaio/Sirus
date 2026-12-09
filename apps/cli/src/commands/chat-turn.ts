import type { Ask, CallMode, TurnEnding } from '@sirus/contracts'
import { toSirusError } from '@sirus/contracts'
import { LoadRefusedError, type SirusCore, type Skill, type StartedTurn } from '@sirus/runtime'
import { CliFailure, EXIT_REFUSED } from '../cli-failure.js'
import type { InterruptGuard } from '../interrupt.js'
import { loadRefusalText } from '../load-refusal.js'
import { initialRenderState, renderEvent } from '../render/index.js'
import { createStyle } from '../render/style.js'
import type { CommandContext } from './context.js'

/** Everything that stays the same across the turns of one chat. */
export interface ChatSession {
  readonly ctx: CommandContext
  readonly core: SirusCore
  readonly sessionId: string
  readonly model: string | undefined
  readonly numCtx: number | undefined
  readonly callMode: CallMode | undefined
  readonly skill: Skill
  readonly demoTools: boolean
  /** The orchestrator checkbox: the router picks the model per request. */
  readonly orchestrator: boolean
  readonly guard: InterruptGuard
  readonly ask: Ask
  /** Remembers that the first turn already printed the model line. */
  readonly announced: { done: boolean }
}

export interface TurnOutcome {
  readonly ending: TurnEnding | undefined
}

function describeMode(session: ChatSession, turn: StartedTurn): string {
  if (session.callMode !== undefined) return `call mode ${turn.callMode} (chosen with --mode)`
  return turn.measured
    ? `call mode ${turn.callMode} (from its profile)`
    : `call mode ${turn.callMode} (default: this model has not been probed)`
}

function announce(session: ChatSession, turn: StartedTurn): void {
  if (session.announced.done) return
  session.announced.done = true
  const { ctx } = session
  const style = createStyle(ctx.color)
  if (turn.notice !== undefined) ctx.io.stdout(`${turn.notice}\n`)
  const tools = session.demoTools ? 'demo tools only' : `${turn.skill} skill`
  const mode = turn.orchestrator ? ' · orchestrator' : ''
  const note = `${turn.model.name} · context ${String(turn.numCtx)} · ${describeMode(session, turn)} · ${tools}${mode}`
  ctx.io.stdout(`${style.dim(note)}\n`)
}

async function start(
  session: ChatSession,
  text: string,
  signal: AbortSignal,
): Promise<StartedTurn> {
  try {
    return await session.core.startTurn(session.sessionId, {
      text,
      ask: session.ask,
      signal,
      skill: session.skill,
      orchestrator: session.orchestrator,
      ...(session.model === undefined ? {} : { model: session.model }),
      ...(session.numCtx === undefined ? {} : { numCtx: session.numCtx }),
      ...(session.callMode === undefined ? {} : { callMode: session.callMode }),
    })
  } catch (error) {
    if (error instanceof LoadRefusedError) {
      throw new CliFailure(loadRefusalText(error.message, error), EXIT_REFUSED)
    }
    throw error
  }
}

/** Run one turn: stream its events through the renderer to the terminal. */
export async function runChatTurn(session: ChatSession, text: string): Promise<TurnOutcome> {
  const { ctx } = session
  const signal = session.guard.beginTurn()
  try {
    const turn = await start(session, text, signal)
    announce(session, turn)
    let render = initialRenderState({ color: ctx.color, showPrompt: false })
    let ending: TurnEnding | undefined
    for await (const event of turn.events) {
      const rendered = renderEvent(event, render)
      render = rendered.state
      ctx.io.stdout(rendered.text)
      if (event.type === 'final') ending = event.result.ending
    }
    const result = await turn.done
    if (result === undefined && ending === undefined) {
      ctx.io.stderr(`warning: ${toSirusError('the turn ended without a result').message}\n`)
    }
    return { ending }
  } finally {
    session.guard.endTurn()
  }
}
