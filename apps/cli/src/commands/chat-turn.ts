import type {
  Ask,
  CallMode,
  ChatMessage,
  ModelProfile,
  ModelRef,
  ToolRegistry,
  TraceSink,
  TurnEnding,
  TurnEvent,
  TurnInput,
} from '@sirus/contracts'
import { toSirusError } from '@sirus/contracts'
import { exchangeMessages, historyBudgetChars, trimHistory } from '../history.js'
import { keepAliveForRequest } from '../keep-alive.js'
import type { InterruptGuard } from '../interrupt.js'
import { initialRenderState, renderEvent } from '../render/index.js'
import type { CommandContext } from './context.js'

/** Everything that stays the same across the turns of one chat. */
export interface ChatSession {
  readonly ctx: CommandContext
  readonly model: ModelRef
  readonly profile: ModelProfile
  readonly numCtx: number
  readonly callMode: CallMode | undefined
  readonly trace: TraceSink
  readonly guard: InterruptGuard
  readonly ask: Ask
  readonly tools: ToolRegistry
}

export interface TurnOutcome {
  /** The chat history to carry into the next turn. */
  readonly history: readonly ChatMessage[]
  readonly ending: TurnEnding | undefined
}

function inputFor(
  session: ChatSession,
  turnId: string,
  history: readonly ChatMessage[],
  text: string,
  keepAlive: number | undefined,
): TurnInput {
  return {
    turnId,
    mode: 'chat',
    cwd: session.ctx.env.cwd,
    model: session.model,
    history,
    text,
    options: {
      numCtx: session.numCtx,
      ...(keepAlive === undefined ? {} : { keepAlive }),
      ...(session.callMode === undefined ? {} : { callMode: session.callMode }),
    },
  }
}

async function flushTrace(session: ChatSession): Promise<void> {
  try {
    await session.trace.flush()
  } catch (error) {
    session.ctx.io.stderr(`warning: ${toSirusError(error).message}\n`)
  }
}

/**
 * Run one turn: stream its events through the renderer to the terminal and
 * into the trace, then return the history for the next turn.
 */
export async function runChatTurn(
  session: ChatSession,
  history: readonly ChatMessage[],
  text: string,
): Promise<TurnOutcome> {
  const { ctx, trace } = session
  const turnId = ctx.env.idGen.next('turn')
  const keepAlive = await keepAliveForRequest(ctx, session.model.name)
  const signal = session.guard.beginTurn()
  const deps = {
    provider: ctx.provider,
    tools: session.tools,
    profile: session.profile,
    trace,
    clock: ctx.env.clock,
    idGen: ctx.env.idGen,
    ask: session.ask,
    signal,
  }
  let render = initialRenderState({ color: ctx.color, showPrompt: false })
  let answer = ''
  let seen: readonly TurnEvent[] = []
  let ending: TurnEnding | undefined
  try {
    for await (const event of ctx.env.runTurn(
      inputFor(session, turnId, history, text, keepAlive),
      deps,
    )) {
      seen = [...seen, event]
      trace.write({ ts: event.ts, turnId, kind: 'event', data: { ...event } })
      const rendered = renderEvent(event, render)
      render = rendered.state
      ctx.io.stdout(rendered.text)
      if (event.type === 'final') {
        answer = event.result.summary
        ending = event.result.ending
      }
    }
  } finally {
    session.guard.endTurn()
    await flushTrace(session)
  }
  const next = [...history, ...exchangeMessages(text, seen, answer)]
  return { history: trimHistory(next, historyBudgetChars(session.numCtx)), ending }
}
