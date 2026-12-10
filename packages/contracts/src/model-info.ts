import { z } from 'zod'
import { IdSchema, IsoTimestampSchema, type Contract } from './primitives.js'

/** A content digest as a runtime reports it; also the key of the model's profile file. */
export const DigestSchema = z
  .string()
  .regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/, 'letters, digits, _ . : - only')

const bytes = z.number().int().nonnegative()

/** Which model on which provider. `provider` is a `ModelProvider.id`. */
export const ModelRefSchema = z.strictObject({
  provider: IdSchema,
  name: z.string().min(1),
})

export type ModelRef = Contract<typeof ModelRefSchema>

/** One installed model, from the runtime's model list. */
export const ModelInfoSchema = z.strictObject({
  name: z.string().min(1),
  digest: DigestSchema,
  sizeBytes: bytes,
  modifiedAt: IsoTimestampSchema.optional(),
  family: z.string().min(1).optional(),
  parameterSize: z.string().min(1).optional(),
  quantization: z.string().min(1).optional(),
  /** The runtime reports it as hosted elsewhere (a cloud model), not run on this machine. */
  remote: z.boolean().optional(),
})

export type ModelInfo = Contract<typeof ModelInfoSchema>

/** One model resident in memory right now. */
export const LoadedModelSchema = z.strictObject({
  name: z.string().min(1),
  digest: DigestSchema,
  sizeBytes: bytes,
  /** The part of `sizeBytes` held in GPU memory. */
  vramBytes: bytes,
  /** The context window it was loaded with, in tokens. */
  contextLength: z.number().int().positive(),
  /** When the runtime will unload it (far future for "keep loaded"). */
  expiresAt: IsoTimestampSchema,
})

export type LoadedModel = Contract<typeof LoadedModelSchema>

/**
 * What the runtime *claims* about a model. These labels are never trusted for
 * routing: the probe's `ModelProfile` decides what a model can do.
 */
export const ModelCapabilitiesSchema = z.strictObject({
  tools: z.boolean(),
  vision: z.boolean(),
  thinking: z.boolean(),
  embedding: z.boolean(),
})

export type ModelCapabilities = Contract<typeof ModelCapabilitiesSchema>

export const ModelDetailsSchema = z.strictObject({
  name: z.string().min(1),
  families: z.array(z.string().min(1)),
  parameterSize: z.string(),
  quantization: z.string(),
  capabilities: ModelCapabilitiesSchema,
  /** The context length the model was trained for, in tokens. */
  maxContext: z.number().int().positive(),
  /**
   * Bytes of KV cache one context token costs, worked out from the model's layers, KV heads and
   * head size (16-bit cache). Absent when the runtime does not report the architecture.
   */
  kvBytesPerToken: z.number().positive().optional(),
})

export type ModelDetails = Contract<typeof ModelDetailsSchema>
