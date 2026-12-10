import { PullModelNameSchema } from '@sirus/contracts'
import { availableMemoryBytes } from '@sirus/platform'
import {
  checkFit,
  DEFAULT_KV_BYTES_PER_TOKEN,
  estimateLoadBytes,
  gpuBudgetBytes,
} from '@sirus/provider'
import { formatBytes } from '@sirus/runtime'
import { CliFailure } from '../cli-failure.js'
import { findModel, type CommandContext } from './context.js'

const DEFAULT_NUM_CTX = 8192
/** How long a CLI load keeps the model: a short, finite time, never "forever". */
const KEEP_ALIVE_SECONDS = 300

export interface LoadOptions {
  readonly numCtx?: string | undefined
}

function parseNumCtx(text: string | undefined): number {
  if (text === undefined) return DEFAULT_NUM_CTX
  const value = Number(text)
  if (!Number.isInteger(value) || value < 256) {
    throw new CliFailure('--num-ctx must be a whole number of tokens, at least 256.')
  }
  return value
}

/** `sirus models load <name>`: load an installed model, only when it fits in memory. */
export async function modelsLoadCommand(
  ctx: CommandContext,
  name: string,
  options: LoadOptions,
): Promise<void> {
  const load = ctx.provider.loadModel?.bind(ctx.provider)
  if (load === undefined) throw new CliFailure('This runtime does not load models on request.')
  const numCtx = parseNumCtx(options.numCtx)
  const [roster, resident] = await Promise.all([
    ctx.provider.listModels(),
    ctx.provider.loadedModels(),
  ])
  const model = findModel(roster, name)
  if (resident.some((entry) => entry.name === name)) {
    ctx.io.stdout(`${name} is already loaded.\n`)
    return
  }
  const available = await availableMemoryBytes({
    platform: ctx.env.platform,
    exec: ctx.env.exec,
    freemem: ctx.env.freeMemBytes,
  })
  const fit = checkFit({
    neededBytes: estimateLoadBytes(model.sizeBytes, numCtx, DEFAULT_KV_BYTES_PER_TOKEN),
    budgetBytes: gpuBudgetBytes(ctx.env.totalMemBytes),
    loadedVramBytes: resident.reduce((sum, entry) => sum + entry.vramBytes, 0),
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
