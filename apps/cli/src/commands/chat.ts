import { SirusError, type TurnEnding } from '@sirus/contracts'
import { EXIT_INTERRUPTED, parseCliInput } from '../cli-failure.js'
import { createCliCore } from '../core-factory.js'
import { createInterruptGuard, type InterruptGuard } from '../interrupt.js'
import { ChatOptionsSchema } from '../options.js'
import { createStyle } from '../render/style.js'
import { createTerminalAsk } from '../terminal-ask.js'
import { runChatTurn, type ChatSession } from './chat-turn.js'
import { offerUnloadOnExit } from './quit-prompt.js'
import { explainRuntimeError, type CommandContext } from './context.js'

const EXIT_WORDS = new Set(['/exit', '/quit'])

function exitCodeFor(ending: TurnEnding | undefined, guard: InterruptGuard): number {
  if (guard.exitRequested || ending === 'cancelled') return EXIT_INTERRUPTED
  return ending === undefined || ending === 'answered' ? 0 : 1
}

async function readLine(session: ChatSession): Promise<string | undefined> {
  try {
    return await session.ctx.env.lines.read(session.guard.exitSignal)
  } catch (error) {
    if (error instanceof SirusError && error.code === 'cancelled') return undefined
    throw error
  }
}

async function repl(session: ChatSession, banner: string): Promise<void> {
  const { ctx, guard } = session
  const style = createStyle(ctx.color)
  ctx.io.stdout(`${banner}\n`)
  while (!guard.exitRequested) {
    guard.beginPrompt()
    ctx.io.stdout(style.bold('› '))
    const line = await readLine(session)
    const text = line?.trim()
    if (text === undefined || EXIT_WORDS.has(text)) break
    if (text === '') continue
    await runChatTurn(session, text)
  }
  ctx.io.stdout('\n')
}

/** `sirus chat`: one turn with a prompt, or a multi-turn session reading stdin. */
export async function chatCommand(
  ctx: CommandContext,
  prompt: string | undefined,
  rawOptions: unknown,
): Promise<number> {
  const options = parseCliInput(ChatOptionsSchema, rawOptions, 'chat options')
  const guard = createInterruptGuard()
  const unsubscribe = ctx.env.interrupts.subscribe(() => {
    const action = guard.interrupt()
    if (action === 'cancel-turn') ctx.io.stderr('\nCancelling… (press Ctrl+C again to exit)\n')
    if (action === 'hint') ctx.io.stderr('\n(press Ctrl+C again to exit)\n')
  })
  const core = createCliCore(ctx, {
    workspace: options.workspace,
    allowLoad: options.yes,
    demoTools: options.demoTools,
    computer: options.computer,
    screen: options.screen,
  })
  try {
    const { id } = await core.sessions.create()
    const session: ChatSession = {
      ctx,
      core,
      sessionId: id,
      model: options.model,
      numCtx: options.numCtx,
      callMode: options.mode,
      skill: options.skill,
      demoTools: options.demoTools,
      orchestrator: options.orchestrator,
      guard,
      ask: createTerminalAsk({ write: ctx.io.stdout, lines: ctx.env.lines, color: ctx.color }),
      announced: { done: false },
    }
    if (prompt !== undefined) {
      const outcome = await runChatTurn(session, prompt)
      return exitCodeFor(outcome.ending, guard)
    }
    const style = createStyle(ctx.color)
    await repl(session, style.dim('Type /exit to quit. Ctrl+C cancels a turn.'))
    // A second Ctrl+C means "get me out": no questions then, and the model stays loaded.
    if (!guard.exitRequested) await offerUnloadOnExit(ctx, core)
    return exitCodeFor(undefined, guard)
  } catch (error) {
    return explainRuntimeError(error, ctx.runtime)
  } finally {
    unsubscribe()
    ctx.env.lines.close()
    await core.close()
  }
}
