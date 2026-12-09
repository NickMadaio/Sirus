import { z } from 'zod'
import { IsoTimestampSchema, type Contract } from './primitives.js'

/**
 * A companion app's claim on a SIRUS surface. The companion writes
 * `<SIRUS app data>/surface-claims/<name>.json` and rewrites it at least every
 * 10 seconds. SIRUS treats a claim as live for 30 seconds after `heartbeatAt`;
 * while one is live, SIRUS hides its own chat bar and frees its global shortcut.
 */
export const SurfaceClaimSchema = z.strictObject({
  format: z.literal('sirus-surface-claim'),
  version: z.literal(1),
  /** Only the chat bar can be claimed for now. */
  surface: z.literal('chatbar'),
  /** Display name shown to the user ("The chat bar is handled by <owner>"). */
  owner: z.string().min(1),
  /** The companion's process id. */
  pid: z.number().int().positive(),
  /** When the companion last proved it is alive. */
  heartbeatAt: IsoTimestampSchema,
})

export type SurfaceClaim = Contract<typeof SurfaceClaimSchema>
