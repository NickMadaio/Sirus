import { join } from 'node:path'
import type { SetupStep } from '@sirus/app-api'
import { toSirusError } from '@sirus/contracts'
import {
  createSetupService,
  createSettingsFilePort,
  defaultSettings,
  type SetupDeps,
  type SetupService,
} from '@sirus/setup'
import { CliFailure, parseCliInput } from '../cli-failure.js'
import { SetupOptionsSchema } from '../options.js'
import { createStyle } from '../render/style.js'
import { STEP_INTRO } from '../setup/copy.js'
import { createPrompter } from '../setup/prompter.js'
import type { StepContext } from '../setup/step-context.js'
import { brainStep } from '../setup/steps-brain.js'
import { modelsStep } from '../setup/steps-models.js'
import { accountsStep, doneStep, permissionsStep, searchStep } from '../setup/steps-rest.js'
import { chatCommand } from './chat.js'
import type { CommandContext } from './context.js'

const ORDER: readonly SetupStep[] = ['models', 'brain', 'search', 'accounts', 'permissions', 'done']

function buildService(ctx: CommandContext): SetupService {
  const { env } = ctx
  const defaults = defaultSettings(env.vars)
  const base: SetupDeps = {
    settings: createSettingsFilePort(
      join(ctx.dirs.home, 'settings.json'),
      {
        ...defaults,
        runtime: {
          kind: ctx.runtime.kind === 'openai' ? 'openai-compatible' : 'ollama',
          baseUrl: ctx.runtime.baseUrl,
        },
      },
      (text) => {
        ctx.io.stderr(`${text}\n`)
      },
    ),
    fetch: env.fetch,
    env: env.vars,
    platform: env.platform,
    ...(env.arch === undefined ? {} : { arch: env.arch }),
    homeDir: env.homeDir,
    dataDir: ctx.dirs.home,
    totalMemBytes: env.totalMemBytes,
    clock: env.clock,
    exec: env.exec,
    probe: env.probe,
    createProvider: (runtime, fetchFn) =>
      env.createProvider(
        { kind: runtime.kind === 'ollama' ? 'ollama' : 'openai', baseUrl: runtime.baseUrl },
        fetchFn,
      ),
  }
  return createSetupService({ ...base, ...env.setup })
}

interface StepOutcome {
  readonly code: number
  /** False when the step did not do its job (so it is not recorded as done). */
  readonly completed: boolean
}

const finished = (code: number): StepOutcome => ({ code, completed: true })

/** Run one step; a step that throws is reported, not fatal. */
async function runStep(step: SetupStep, sc: StepContext): Promise<StepOutcome> {
  sc.say('')
  sc.say(sc.style.bold(STEP_INTRO[step]))
  try {
    switch (step) {
      case 'models':
        await modelsStep(sc)
        return finished(0)
      case 'brain':
        // With --yes nothing is created unasked, so an unset brain stays "not done".
        return { code: 0, completed: (await brainStep(sc)) || !sc.assumeYes }
      case 'search':
        await searchStep(sc)
        return finished(0)
      case 'accounts':
        await accountsStep(sc)
        return finished(0)
      case 'permissions':
        await permissionsStep(sc)
        return finished(0)
      case 'done':
        return finished(await doneStep(sc))
    }
  } catch (error) {
    sc.say(sc.style.red(`This step did not finish: ${toSirusError(error).message}`))
    return { code: 1, completed: false }
  }
}

/** `sirus setup`: walk the first-run steps in the terminal. Returns the exit code. */
export async function setupCommand(ctx: CommandContext, rawOptions: unknown): Promise<number> {
  const options = parseCliInput(SetupOptionsSchema, rawOptions, 'setup options')
  const style = createStyle(ctx.color)
  const service = buildService(ctx)
  const prompter = createPrompter({
    io: ctx.io,
    lines: ctx.env.lines,
    style,
    assumeYes: options.yes,
  })
  const sc: StepContext = {
    ...prompter,
    service,
    style,
    runChat: (question) => chatCommand(ctx, question, { skill: 'research' }),
  }
  const steps = options.step === undefined ? ORDER : [options.step]
  let code = 0
  for (const step of steps) {
    const outcome = await runStep(step, sc)
    code = Math.max(code, outcome.code)
    if (outcome.completed && (step !== 'done' || outcome.code === 0)) {
      await service.completeStep(step).catch(() => undefined)
    }
  }
  if (options.step === undefined) {
    try {
      await service.finish()
    } catch (error) {
      throw new CliFailure(`Could not save setup: ${toSirusError(error).message}`)
    }
    sc.say('')
    sc.say(
      style.green('Setup finished. Run "sirus chat" to start, or "sirus setup" again any time.'),
    )
  }
  return code
}
