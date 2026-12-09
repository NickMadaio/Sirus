import { z } from 'zod'
import { CallModeSchema } from './call-mode.js'
import { SirusError } from './errors.js'
import { DigestSchema } from './model-info.js'
import { ProviderKindSchema } from './model-provider.js'
import { ModelTierSchema } from './model-tier.js'
import { IsoTimestampSchema, type Contract } from './primitives.js'
import { PROBE_TEST_IDS, ProbeTestIdSchema, ProbeTestResultSchema } from './probe-result.js'

const share = z.number().min(0).max(1)
const tokens = z.number().int().positive()
const rate = z.number().nonnegative()

export const ParallelCallsSchema = z.enum(['none', 'sequentialOnly', 'parallel'])
/** `optional`: `think` can be switched; `forced`: always on (maybe with levels). */
export const ThinkingSupportSchema = z.enum(['none', 'optional', 'forced'])
export const ThinkLevelSchema = z.enum(['low', 'medium', 'high'])
export const EditFormatSchema = z.enum(['searchReplace', 'wholeFile'])

/** Sampling defaults from the model card. */
export const SamplingSchema = z.strictObject({
  temperature: z.number().min(0).max(2).optional(),
  topP: share.optional(),
  topK: z.number().int().nonnegative().optional(),
  minP: share.optional(),
  repeatPenalty: z.number().nonnegative().optional(),
  presencePenalty: z.number().optional(),
})

const ProbeTestsSchema = z
  .record(ProbeTestIdSchema, ProbeTestResultSchema)
  .refine((tests) => PROBE_TEST_IDS.every((id) => tests[id].id === id), {
    error: 'each test result must sit under its own id',
  })

/**
 * What the probe learned about one model on one runtime. Persisted as
 * `profiles/<digest>.json`; the runtime reads it instead of trusting labels.
 */
export const ModelProfileSchema = z.strictObject({
  model: z.string().min(1),
  digest: DigestSchema,
  /** `ModelProvider.id` that served the probe. */
  runtimeId: z.string().min(1),
  runtimeKind: ProviderKindSchema,
  /** Runtime version: a runtime upgrade triggers a re-probe. */
  runtimeVersion: z.string().min(1),
  probedAt: IsoTimestampSchema,
  probeVersion: z.number().int().positive(),
  /** The runtime's own capability labels, recorded but never trusted. */
  capabilitiesLabel: z.array(z.string().min(1)),
  callMode: CallModeSchema,
  nativeTools: z.boolean(),
  argAccuracy: share,
  callRestraint: z.boolean(),
  parallelCalls: ParallelCallsSchema,
  sequentialOk: z.boolean(),
  jsonReliability: share,
  jsonWithThinkOk: z.boolean(),
  textModeOk: z.boolean(),
  thinking: ThinkingSupportSchema,
  /** Levels `think` accepts when the model takes levels instead of on/off. */
  thinkLevels: z.array(ThinkLevelSchema),
  thinkOverheadTokens: z.number().int().nonnegative(),
  vision: z.boolean(),
  maxUsefulCtx: tokens,
  recommendedNumCtx: tokens,
  tokensPerSec: rate,
  promptTokensPerSec: rate,
  coldLoadSec: rate,
  memoryGB: rate,
  /** T0 found it below the usable speed bar. */
  tooSlow: z.boolean(),
  /** Most tools shown to the model at once. */
  toolBudget: z.number().int().positive(),
  editFormat: EditFormatSchema,
  sampling: SamplingSchema,
  tier: ModelTierSchema,
  notes: z.array(z.string()),
  tests: ProbeTestsSchema,
})

export type ModelProfile = Contract<typeof ModelProfileSchema>
export type ParallelCalls = z.infer<typeof ParallelCallsSchema>
export type ThinkingSupport = z.infer<typeof ThinkingSupportSchema>
export type ThinkLevel = z.infer<typeof ThinkLevelSchema>
export type EditFormat = z.infer<typeof EditFormatSchema>
export type Sampling = Contract<typeof SamplingSchema>

/** `profiles/<digest>.json` file name; `:` becomes `-` so it is safe on every OS. */
export function profileFileName(digest: string): string {
  if (!DigestSchema.safeParse(digest).success) {
    throw new SirusError('validation', `Not a valid model digest: ${JSON.stringify(digest)}`)
  }
  return `${digest.replaceAll(':', '-')}.json`
}
