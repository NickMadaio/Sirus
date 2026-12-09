import { DEFAULT_KEEP_ALIVE_SECONDS, keepAliveFor } from '@sirus/models'
import type { LoadedModel } from '@sirus/contracts'
import type { CommandContext } from './commands/context.js'

/**
 * The `keep_alive` to send with the next request to `model`: never shorter
 * than what another app loaded it for. `undefined` for a runtime that has no
 * such setting. `loaded` saves a second read when the caller already has it.
 */
export async function keepAliveForRequest(
  ctx: CommandContext,
  model: string,
  loaded?: readonly LoadedModel[],
): Promise<number | undefined> {
  if (ctx.provider.kind !== 'ollama') return undefined
  const resident = loaded ?? (await ctx.provider.loadedModels().catch(() => []))
  return keepAliveFor({
    loaded: resident,
    model,
    now: ctx.env.clock.now(),
    configuredSeconds: DEFAULT_KEEP_ALIVE_SECONDS,
  })
}
