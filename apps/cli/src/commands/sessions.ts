import { isSirusError } from '@sirus/contracts'
import { CliFailure } from '../cli-failure.js'
import { createCliCore } from '../core-factory.js'
import { initialRenderState, renderEvents } from '../render/index.js'
import { createStyle } from '../render/style.js'
import { formatTable } from '../table.js'
import type { CommandContext } from './context.js'

/** `sirus sessions list`: saved chats, newest first. */
export async function sessionsListCommand(ctx: CommandContext): Promise<void> {
  const core = createCliCore(ctx)
  try {
    const sessions = await core.sessions.list()
    if (sessions.length === 0) {
      ctx.io.stdout('No sessions yet.\n')
      return
    }
    const rows = sessions.map((s) => [
      s.id,
      s.title,
      s.projectId,
      s.updatedAt,
      String(s.turnIds.length),
    ])
    ctx.io.stdout(`${formatTable(['ID', 'TITLE', 'PROJECT', 'UPDATED', 'TURNS'], rows)}\n`)
  } finally {
    await core.close()
  }
}

/** `sirus sessions show <id>`: replay a saved chat through the same renderer as a live one. */
export async function sessionsShowCommand(ctx: CommandContext, id: string): Promise<void> {
  const core = createCliCore(ctx)
  try {
    const { session, events } = await core.sessions.get(id)
    const style = createStyle(ctx.color)
    ctx.io.stdout(
      `${style.dim(`session ${session.id} · ${session.title} · ${session.projectId}`)}\n`,
    )
    const turns = session.turnIds.map((turnId) => events.filter((e) => e.turnId === turnId))
    for (const turn of turns) {
      ctx.io.stdout(
        renderEvents(turn, initialRenderState({ color: ctx.color, showPrompt: true })).text,
      )
    }
  } catch (error) {
    if (isSirusError(error) && error.code === 'validation') throw new CliFailure(error.message)
    throw error
  } finally {
    await core.close()
  }
}
