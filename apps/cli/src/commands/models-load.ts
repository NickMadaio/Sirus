import { PullModelNameSchema } from '@sirus/contracts'
import { availableMemoryBytes } from '@sirus/platform'
import { defaultNumCtx, formatBytes, loadFit } from '@sirus/runtime'
import { CliFailure } from '../cli-failure.js'
import { NumCtxSchema } from '../options.js'
import { findModel, type CommandContext } from './context.js'

/** How long a CLI load keeps the model: a short, finite time, never "forever". */
const KEEP_ALIVE_SECONDS = 300

export interface LoadOptions {
  readonly numCtx?: string | undefined
}

function parseNumCtx(text: string | undefined): number | undefined {
  if (text === undefined) return undefined
  const parsed = NumCtxSchema.safeParse(text)
  if (!parsed.success) {
    throw new CliFailure('--num-ctx must be a whole number of tokens, from 512 to 1048576.')
  }
  return parsed.data
}

/** `sirus models load <name>`: load an installed model, only when it fits in memory. */
export async function modelsLoadCommand(
  ctx: CommandContext,
  name: string,
  options: LoadOptions,
): Promise<void> {
  const load = ctx.provider.loadModel?.bind(ctx.provider)
  if (load === undefined) throw new CliFailure('This runtime does not load models on request.')
  const asked = parseNumCtx(options.numCtx)
  const [roster, resident] = await Promise.all([
    ctx.provider.listModels(),
    ctx.provider.loadedModels(),
  ])
  const model = findModel(roster, name)
  const numCtx = asked ?? defaultNumCtx(model)
  if (resident.some((entry) => entry.name === name)) {
    ctx.io.stdout(`${name} is already loaded.\n`)
    return
  }
  const available = await availableMemoryBytes({
    platform: ctx.env.platform,
    exec: ctx.env.exec,
    freemem: ctx.env.freeMemBytes,
  })
  const fit = loadFit({
    sizeBytes: model.sizeBytes,
    numCtx,
    resident,
    totalMemBytes: ctx.env.totalMemBytes,
    availableBytes: available,
  })
  if (!fit.fits) {
    throw new CliFailure(
      `${name} won't fit: it needs about ${formatBytes(fit.neededBytes)} and ${formatBytes(fit.roomBytes)} is free. Nothing was loaded.`,
    )
  }
  await load({ model: name, numCtx, keepAliveSeconds: KEEP_ALIVE_SECONDS })
  ctx.io.stdout(`Loaded ${name} (context ${String(numCtx)}).\n`)
}

/** `sirus models pull <name>`: download a model, showing progress. */
export async function modelsPullCommand(ctx: CommandContext, name: string): Promise<void> {
  const parsed = PullModelNameSchema.safeParse(name)
  if (!parsed.success) {
    throw new CliFailure(`"${name}" is not a model name. Use name or name:tag, like llama3.2:3b.`)
  }
  const pull = ctx.provider.pullModel?.bind(ctx.provider)
  if (pull === undefined) throw new CliFailure('This runtime does not download models.')
  let last = ''
  for await (const step of pull(parsed.data)) {
    const percent =
      step.totalBytes !== undefined && step.totalBytes > 0 && step.completedBytes !== undefined
        ? ` ${String(Math.floor((step.completedBytes / step.totalBytes) * 100))}%`
        : ''
    const line = `${step.status}${percent}`
    if (line !== last) ctx.io.stdout(`${line}\n`)
    last = line
  }
  ctx.io.stdout(`Pulled ${parsed.data}.\n`)
}

/**
 * `sirus models unload <name>`. Only the running SIRUS app (or server) knows which models it
 * loaded, and the CLI has no connection to it, so a CLI process cannot tell its own models from
 * another app's. It refuses rather than guess, and says where the unload is done.
 */
export function modelsUnloadCommand(_ctx: CommandContext, name: string): Promise<void> {
  return Promise.reject(
    new CliFailure(
      `The CLI cannot unload ${name}: only the running SIRUS app knows which models it loaded, ` +
        'and SIRUS never unloads another app’s model. Unload it from the SIRUS app ' +
        '(the model picker or Settings › Models › Loaded now, "Unload"); a model SIRUS loaded ' +
        'also ends by itself after its keep-alive.',
    ),
  )
}
