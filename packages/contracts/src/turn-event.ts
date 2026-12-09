import { z } from 'zod'

/**
 * The envelope every turn event shares. Event-specific payloads extend this
 * later; `type` stays a free-form string until the event catalogue exists.
 */
export const TurnEventSchema = z.strictObject({
  turnId: z.string().min(1),
  /** Position of this event within its turn, starting at 0. */
  seq: z.number().int().nonnegative(),
  /** ISO 8601 timestamp in UTC. */
  ts: z.iso.datetime(),
  type: z.string().min(1),
  /** The turn that spawned this one, when it is a delegated sub-turn. */
  parentId: z.string().min(1).optional(),
})

export type TurnEvent = z.infer<typeof TurnEventSchema>
