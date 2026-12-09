import { isSirusError } from '@sirus/contracts'
import { CliFailure, parseCliInput } from '../cli-failure.js'
import { createCliCore } from '../core-factory.js'
import { TurnIdSchema } from '../options.js'
import type { CommandContext } from './context.js'

/** `sirus undo [turnId]`: put back the files a turn changed (the last turn when none is named). */
export async function undoCommand(ctx: CommandContext, rawTurnId: string | undefined) {
  const turnId =
    rawTurnId === undefined ? undefined : parseCliInput(TurnIdSchema, rawTurnId, 'turn id')
  const core = createCliCore(ctx)
  try {
    const result = await core.undo(turnId)
    const lines = result.restored.map((path) => `  ${path}`).join('\n')
    ctx.io.stdout(
      `Undid turn ${result.turnId}: ${String(result.restored.length)} change(s) restored.\n${lines}\n`,
    )
  } catch (error) {
    if (isSirusError(error) && error.code === 'validation') throw new CliFailure(error.message)
    throw error
  } finally {
    await core.close()
  }
}
