import { z } from 'zod'

/**
 * Whether SIRUS may read the screen. `allowed` and `not_granted` come from asking the helper (a
 * check that never raises a dialog); `unavailable` is when it cannot be asked: screen viewing is
 * off, this is not a Mac, or the helper is missing. `detail` says why in plain words.
 */
export const ScreenAccessSchema = z.object({
  status: z.enum(['allowed', 'not_granted', 'unavailable']),
  detail: z.string().optional(),
})
export type ScreenAccess = z.infer<typeof ScreenAccessSchema>
