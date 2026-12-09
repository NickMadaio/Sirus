import { TIER_DEFAULTS, type ProbeTestResult } from '@sirus/contracts'
import {
  DEFAULT_KEEP_ALIVE_SECONDS,
  createProfileStore,
  deriveTier,
  keepAliveFor,
} from '@sirus/models'
import { CliFailure, EXIT_REFUSED, parseCliInput } from '../cli-failure.js'
import { checkLoadSafety } from '@sirus/runtime'
import { loadRefusalText } from '../load-refusal.js'
import { ProbeOptionsSchema } from '../options.js'
import { createStyle } from '../render/style.js'
import { fetchRuntimeVersion } from '../runtime-version.js'
import { explainRuntimeError, findModel, type CommandContext } from './context.js'

function resultLine(result: ProbeTestResult, style: ReturnType<typeof createStyle>): string {
  const verdict =
    result.pass === null
      ? style.dim('skipped')
      : result.pass
        ? style.green('pass')
        : style.red('fail')
  const seconds = result.measure.testSec
  const took = typeof seconds === 'number' ? style.dim(` (${seconds.toFixed(1)} s)`) : ''
  return `${result.name} ${verdict}${took}\n`
}

/** `sirus probe <model>`: measure what the model can do, and save the profile. */
export async function probeCommand(
  ctx: CommandContext,
  modelName: string,
  rawOptions: unknown,
): Promise<void> {
  const options = parseCliInput(ProbeOptionsSchema, rawOptions, 'probe options')
  const style = createStyle(ctx.color)
  const { io, provider } = ctx
  try {
    const roster = await provider.listModels()
    const info = findModel(roster, modelName)
    const loaded = await provider.loadedModels()
    const hit = loaded.find((model) => model.name === info.name)
    const details = await provider.showModel(info.name)
    const tierCtx = TIER_DEFAULTS[deriveTier(info)].numCtx
    const numCtx = options.numCtx ?? hit?.contextLength ?? Math.min(tierCtx, details.maxContext)
    if (provider.kind === 'ollama') {
      const safety = checkLoadSafety({
        info,
        numCtx,
        loaded,
        roster,
        totalMemBytes: ctx.env.totalMemBytes,
        allowLoad: options.yes,
      })
      if (!safety.proceed) {
        throw new CliFailure(loadRefusalText(safety.refusal, safety), EXIT_REFUSED)
      }
      if (safety.notice !== undefined) io.stdout(`${safety.notice}\n`)
    }
    const keepAlive =
      provider.kind === 'ollama'
        ? keepAliveFor({
            loaded,
            model: info.name,
            now: ctx.env.clock.now(),
            configuredSeconds: DEFAULT_KEEP_ALIVE_SECONDS,
          })
        : undefined
    io.stdout(`Probing ${info.name} at ${String(numCtx)} tokens of context.\n`)
    const runtimeVersion = await fetchRuntimeVersion(ctx.runtime, ctx.env.fetch)
    const profile = await ctx.env.probe({
      provider,
      model: info.name,
      numCtx,
      keepAlive: keepAlive ?? DEFAULT_KEEP_ALIVE_SECONDS,
      clock: ctx.env.clock,
      runtimeVersion,
      onProgress: (event) => {
        io.stdout(event.type === 'start' ? `  ${event.testId} ` : resultLine(event.result, style))
      },
    })
    await createProfileStore(ctx.dirs.profiles).write(profile)
    io.stdout(
      `Saved profile: callMode ${profile.callMode}, tier ${profile.tier}, ` +
        `toolBudget ${String(profile.toolBudget)}, recommended context ${String(profile.recommendedNumCtx)}.\n`,
    )
  } catch (error) {
    explainRuntimeError(error, ctx.runtime)
  }
}
