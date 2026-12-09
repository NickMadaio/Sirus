import { SirusError } from '@sirus/contracts'
import { listTraces, readTrace, replayTurnEvents, type TraceSummary } from '@sirus/trace'
import { CliFailure, parseCliInput } from '../cli-failure.js'
import { TraceListOptionsSchema, TurnIdSchema } from '../options.js'
import { initialRenderState, renderEvents } from '../render/index.js'
import { createStyle } from '../render/style.js'
import { formatTable } from '../table.js'
import type { CommandContext } from './context.js'

/** `sirus trace list`: the saved turns, newest first. */
export async function traceListCommand(ctx: CommandContext, rawOptions: unknown): Promise<void> {
  const options = parseCliInput(TraceListOptionsSchema, rawOptions, 'trace options')
  const summaries = await listTraces(ctx.dirs.traces, { limit: options.limit })
  if (summaries.length === 0) {
    ctx.io.stdout(`No traces yet in ${ctx.dirs.traces}\n`)
    return
  }
  const rows = summaries.map((s) => [s.turnId, s.start, s.finalState ?? '-', String(s.recordCount)])
  ctx.io.stdout(`${formatTable(['TURN', 'STARTED', 'STATE', 'RECORDS'], rows)}\n`)
}

function findTrace(summaries: readonly TraceSummary[], turnId: string): TraceSummary {
  const exact = summaries.find((s) => s.turnId === turnId)
  if (exact !== undefined) return exact
  const prefixed = summaries.filter((s) => s.turnId.startsWith(turnId))
  if (prefixed.length === 1 && prefixed[0] !== undefined) return prefixed[0]
  const detail =
    prefixed.length > 1
      ? `"${turnId}" matches ${String(prefixed.length)} turns`
      : `No trace for turn "${turnId}"`
  throw new CliFailure(detail)
}

/** `sirus trace show <turnId>`: replay a saved turn through the same renderer as a live chat. */
export async function traceShowCommand(ctx: CommandContext, rawTurnId: string): Promise<void> {
  const turnId = parseCliInput(TurnIdSchema, rawTurnId, 'turn id')
  const found = findTrace(await listTraces(ctx.dirs.traces), turnId)
  const { records, malformed } = await readTrace(found.path)
  const events = (() => {
    try {
      return replayTurnEvents(records)
    } catch (error) {
      if (!(error instanceof SirusError) || error.code !== 'validation') throw error
      ctx.io.stderr(`warning: ${error.message}; showing what is there\n`)
      return replayTurnEvents(records, { validate: false })
    }
  })()
  if (malformed.length > 0) {
    ctx.io.stderr(`warning: skipped ${String(malformed.length)} unreadable line(s)\n`)
  }
  const style = createStyle(ctx.color)
  ctx.io.stdout(`${style.dim(`trace ${found.turnId} · ${found.start}`)}\n`)
  const state = initialRenderState({ color: ctx.color, showPrompt: true })
  ctx.io.stdout(renderEvents(events, state).text)
}
