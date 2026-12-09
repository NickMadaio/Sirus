import { SirusError } from '@sirus/contracts'
import { formatBytes, type SirusCore } from '@sirus/runtime'
import type { CommandContext } from './context.js'

const YES = new Set(['y', 'yes'])

async function readAnswer(ctx: CommandContext): Promise<string> {
  try {
    return ((await ctx.env.lines.read()) ?? '').trim().toLowerCase()
  } catch (error) {
    if (error instanceof SirusError && error.code === 'cancelled') return ''
    throw error
  }
}

async function ownedLoaded(core: SirusCore) {
  try {
    const { models } = await core.models()
    return models.filter((model) => model.ownedBySirus && model.loaded !== null)
  } catch {
    // The runtime may be gone already; leaving the chat must never fail on it.
    return []
  }
}

/**
 * When an interactive chat ends, ask about each model this process loaded itself: unload it to
 * free the memory, or keep it loaded. A model that was already loaded is never listed (the core
 * knows only the ones its own requests loaded). The default is to keep. Nothing here changes
 * the exit code.
 */
export async function offerUnloadOnExit(ctx: CommandContext, core: SirusCore): Promise<void> {
  for (const model of await ownedLoaded(core)) {
    const free = formatBytes(model.loaded?.memoryBytes ?? model.sizeBytes)
    ctx.io.stdout(`Unload ${model.name} to free ${free}? [y/N] `)
    if (!YES.has(await readAnswer(ctx))) {
      ctx.io.stdout(`Left ${model.name} loaded.\n`)
      continue
    }
    try {
      await core.unloadModel(model.name)
      ctx.io.stdout(`Unloaded ${model.name}.\n`)
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'unknown error'
      ctx.io.stderr(`Could not unload ${model.name}: ${reason}\n`)
    }
  }
}
