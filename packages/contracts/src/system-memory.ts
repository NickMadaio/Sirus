import { z } from 'zod'
import { IsoTimestampSchema, type Contract } from './primitives.js'

const bytes = z.number().int().nonnegative()

/** Who loaded a model: SIRUS itself (it may unload it) or another app (it never will). */
export const MODEL_OWNERS = ['sirus', 'other'] as const
export const ModelOwnerSchema = z.enum(MODEL_OWNERS)
export type ModelOwner = Contract<typeof ModelOwnerSchema>

/** One model resident in memory, and who put it there. */
export const MemoryModelSchema = z.strictObject({
  name: z.string().min(1),
  sizeBytes: bytes,
  /** The part of `sizeBytes` held in GPU memory. */
  vramBytes: bytes,
  contextLength: z.number().int().positive(),
  expiresAt: IsoTimestampSchema,
  owner: ModelOwnerSchema,
})

export type MemoryModel = Contract<typeof MemoryModelSchema>

/** What the machine's memory looks like now, for the app's memory bar and the load checks. */
export const SystemMemorySchema = z.strictObject({
  /** All of the machine's RAM. */
  totalBytes: bytes,
  /** What a new process could get right now. */
  availableBytes: bytes,
  /** The part of RAM the GPU may use for models. */
  gpuBudgetBytes: bytes,
  /** Memory a load keeps free for the system (a load must leave this much). */
  marginBytes: bytes,
  /** Total size of the models SIRUS loaded. */
  sirusBytes: bytes,
  /** Total size of the models other apps loaded. */
  otherBytes: bytes,
  loaded: z.array(MemoryModelSchema),
})

export type SystemMemory = Contract<typeof SystemMemorySchema>
