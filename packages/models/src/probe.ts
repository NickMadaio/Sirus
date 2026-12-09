import {
  SirusError,
  toSirusError,
  type Clock,
  type ModelDetails,
  type ModelInfo,
  type ModelProfile,
  type ModelProvider,
  type ProbeTestId,
  type ProbeTestResult,
} from '@sirus/contracts'
import { buildProfile } from './build-profile.js'
import { FATAL_CODES, type ProbeContext } from './chat-outcome.js'
import { runT0 } from './tests/t0-speed.js'
import { runT1 } from './tests/t1-native-call.js'
import { runT10, skippedT10 } from './tests/t10-vision.js'
import { runT2 } from './tests/t2-restraint.js'
import { runT3 } from './tests/t3-typed-args.js'
import { runT4 } from './tests/t4-parallel.js'
import { runT5 } from './tests/t5-sequence.js'
import { runT6 } from './tests/t6-json.js'
import { runT7 } from './tests/t7-text.js'
import { runT8 } from './tests/t8-thinking.js'
import { runT9 } from './tests/t9-context.js'

export type ProbeProgress =
  | { readonly type: 'start'; readonly testId: ProbeTestId }
  | { readonly type: 'done'; readonly testId: ProbeTestId; readonly result: ProbeTestResult }

export interface ProbeOptions {
  readonly provider: ModelProvider
  readonly model: string
  /** The context window every call uses. T9 never fills more than this. */
  readonly numCtx: number
  /** Seconds to keep the model loaded; -1 forever. 0 is refused: it would unload a shared model. */
  readonly keepAlive: number
  readonly clock: Clock
  readonly onProgress?: (event: ProbeProgress) => void
  /** The runtime's version string, if the caller knows it. */
  readonly runtimeVersion?: string
  readonly signal?: AbortSignal
}

type TestRunner = (ctx: ProbeContext) => Promise<ProbeTestResult>

const RUNNERS: readonly (readonly [ProbeTestId, TestRunner])[] = [
  ['T0', runT0],
  ['T1', runT1],
  ['T2', runT2],
  ['T3', runT3],
  ['T4', runT4],
  ['T5', runT5],
  ['T6', runT6],
  ['T7', runT7],
  ['T8', runT8],
  ['T9', runT9],
]

async function runGuarded(
  ctx: ProbeContext,
  id: ProbeTestId,
  run: TestRunner,
): Promise<ProbeTestResult> {
  const started = ctx.clock.now()
  try {
    const out = await run(ctx)
    return { ...out, measure: { ...out.measure, testSec: (ctx.clock.now() - started) / 1000 } }
  } catch (cause) {
    const failure = toSirusError(cause)
    if (FATAL_CODES.has(failure.code)) throw failure
    return { id, name: id, pass: false, measure: {}, notes: [`test crashed: ${failure.message}`] }
  }
}

function validateOptions(options: ProbeOptions): void {
  if (options.keepAlive === 0) {
    throw new SirusError('validation', 'The probe never uses keepAlive 0: it would unload a model.')
  }
  if (!Number.isInteger(options.numCtx) || options.numCtx <= 0) {
    throw new SirusError('validation', `numCtx must be a positive integer, got ${options.numCtx}`)
  }
}

async function locate(
  options: ProbeOptions,
  signal: AbortSignal,
): Promise<[ModelInfo, ModelDetails]> {
  const models = await options.provider.listModels(signal)
  const info = models.find((m) => m.name === options.model)
  if (!info) throw new SirusError('model_not_found', `Model not installed: ${options.model}`)
  const details = await options.provider.showModel(options.model, signal)
  if (options.numCtx > details.maxContext) {
    throw new SirusError(
      'validation',
      `numCtx ${options.numCtx} is above the model's maximum of ${details.maxContext}`,
    )
  }
  return [info, details]
}

async function residentBytes(options: ProbeOptions, signal: AbortSignal): Promise<number> {
  try {
    const loaded = await options.provider.loadedModels(signal)
    return loaded.find((m) => m.name === options.model)?.sizeBytes ?? 0
  } catch {
    return 0
  }
}

/**
 * Run the capability probe (T0 to T10, fake tools only) against one model and
 * return its profile. Every call uses the given `numCtx` and `keepAlive`.
 */
export async function probeModel(options: ProbeOptions): Promise<ModelProfile> {
  validateOptions(options)
  const signal = options.signal ?? new AbortController().signal
  const [info, details] = await locate(options, signal)
  const ctx: ProbeContext = {
    provider: options.provider,
    model: options.model,
    numCtx: options.numCtx,
    keepAlive: options.keepAlive,
    clock: options.clock,
    signal,
    details,
  }
  const runners: readonly (readonly [ProbeTestId, TestRunner])[] = [
    ...RUNNERS,
    ['T10', details.capabilities.vision ? runT10 : () => Promise.resolve(skippedT10())],
  ]
  const results: ProbeTestResult[] = []
  for (const [id, run] of runners) {
    options.onProgress?.({ type: 'start', testId: id })
    const result = await runGuarded(ctx, id, run)
    results.push(result)
    options.onProgress?.({ type: 'done', testId: id, result })
  }
  return buildProfile({
    info,
    details,
    runtimeId: options.provider.id,
    runtimeKind: options.provider.kind,
    runtimeVersion: options.runtimeVersion ?? 'unknown',
    probedAtMs: options.clock.now(),
    numCtx: options.numCtx,
    residentBytes: await residentBytes(options, signal),
    tests: Object.fromEntries(results.map((r) => [r.id, r])) as Record<
      ProbeTestId,
      ProbeTestResult
    >,
  })
}
