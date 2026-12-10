import type { SetupModel, SetupModels } from '@sirus/app-api'
import { DOWNLOAD_NOTE, PROBE_NOTE } from './copy.js'
import type { StepContext } from './step-context.js'

const GB = 1024 ** 3

function modelLine(model: SetupModel): string {
  const size = `${(model.sizeBytes / GB).toFixed(1)} GB`
  if (model.embedding) return `${model.name}  ${size}  embedding model`
  const probe =
    model.probe === 'probed' && model.profile !== undefined
      ? `probed: ${model.profile.callMode} calls, ${model.profile.tier} tier`
      : model.probe === 'failed'
        ? `probe failed: ${model.probeMessage ?? 'unknown error'}`
        : model.loaded
          ? 'loaded, not probed'
          : 'not loaded'
  return `${model.name}  ${size}  ${probe}`
}

function printRuntimes({ say, style }: StepContext, data: SetupModels): void {
  say('Runtimes:')
  for (const runtime of data.runtimes) {
    const mark = runtime.reachable ? style.green('found    ') : style.dim('not found')
    const used = runtime.selected && runtime.reachable ? '  (in use)' : ''
    const detail = runtime.version === undefined ? '' : `  version ${runtime.version}`
    say(`  ${mark}  ${runtime.name} at ${runtime.baseUrl}${detail}${used}`)
  }
}

async function chooseRuntime(ctx: StepContext, data: SetupModels): Promise<SetupModels> {
  const inUse = data.runtimes.find((runtime) => runtime.selected)
  const others = data.runtimes.filter((runtime) => runtime.reachable && !runtime.selected)
  const [only] = others
  if (inUse?.reachable === true || only === undefined || others.length !== 1) return data
  const use = await ctx.confirm(
    `${only.name} is running but SIRUS is not set to use it. Use it?`,
    true,
  )
  return use ? ctx.service.useRuntime(only.kind) : data
}

function printHelp(ctx: StepContext, data: SetupModels): void {
  const { say, style } = ctx
  if (data.install !== undefined) {
    say('')
    say(style.bold(`No model runtime answered. Install ${data.install.name}:`))
    for (const [index, step] of data.install.steps.entries()) say(`  ${String(index + 1)}. ${step}`)
    say(`  ${data.install.url}`)
  }
  if (data.starterSet !== undefined && data.models.length === 0) {
    say('')
    say(style.bold(`Suggested models for ${String(data.starterSet.memoryGb)} GB of memory`))
    say(style.dim(data.starterSet.label))
    for (const model of data.starterSet.models) {
      const pick = model.pick === true ? 'SIRUS pick, ' : ''
      say(`  ${model.pullCommand}   (${pick}about ${String(model.approxGb)} GB, ${model.note})`)
      if (model.hint !== undefined) say(style.dim(`    ${model.hint}`))
    }
    say(style.dim(DOWNLOAD_NOTE))
  }
}

async function probeCold(ctx: StepContext, names: readonly string[]): Promise<void> {
  for (const name of names) {
    const first = await ctx.service.probe({ model: name })
    if (first.status === 'refused') ctx.say(ctx.style.yellow(first.message))
    if (first.status !== 'needs_consent') continue
    ctx.say(first.message)
    if (await ctx.confirm(`Load ${name} and probe it?`, false)) {
      await ctx.service.probe({ model: name, allowLoad: true })
      await ctx.service.whenProbesDone()
    }
  }
}

async function probeStep(ctx: StepContext, data: SetupModels): Promise<void> {
  const unprobed = data.models.filter((m) => !m.embedding && m.probe !== 'probed')
  if (unprobed.length === 0) return
  ctx.say(ctx.style.dim(PROBE_NOTE))
  if (await ctx.confirm('Probe the models that are already loaded?', true)) {
    const result = await ctx.service.probe({})
    ctx.say(result.message)
    await ctx.service.whenProbesDone()
  }
  const cold = unprobed.filter((m) => !m.loaded).map((m) => m.name)
  if (cold.length > 0 && !ctx.assumeYes) {
    if (
      await ctx.confirm('Probe models that are not loaded too? You will be asked for each.', false)
    ) {
      await probeCold(ctx, cold)
    }
  }
}

/** Step 1: runtime, models, probing. Loads nothing without a yes. */
export async function modelsStep(ctx: StepContext): Promise<void> {
  const first = await ctx.service.models()
  printRuntimes(ctx, first)
  const data = await chooseRuntime(ctx, first)
  printHelp(ctx, data)
  if (data.models.length === 0) return
  ctx.say('')
  ctx.say('Installed models:')
  for (const model of data.models) ctx.say(`  ${modelLine(model)}`)
  await probeStep(ctx, data)
  const after = await ctx.service.models()
  if (after.models.some((m) => m.probe === 'failed')) {
    ctx.say(ctx.style.yellow('A probe failed. You can retry it later with "sirus probe <model>".'))
  }
}
