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

/** The macOS permissions the Permissions page can look at and ask for. */
export const PERMISSION_KINDS = ['accessibility', 'screenRecording'] as const
export const PermissionKindSchema = z.enum(PERMISSION_KINDS)
export type PermissionKind = z.infer<typeof PermissionKindSchema>

/** Where Accessibility and Screen Recording stand, or why they cannot be looked at (not a Mac, no helper). */
export const ComputerPermissionsSchema = z.discriminatedUnion('status', [
  z.object({
    status: z.literal('checked'),
    accessibility: z.boolean(),
    screenRecording: z.boolean(),
  }),
  z.object({ status: z.literal('unavailable'), reason: z.string() }),
])
export type ComputerPermissions = z.infer<typeof ComputerPermissionsSchema>

export const PermissionRequestBodySchema = z.object({ kind: PermissionKindSchema })
export type PermissionRequestBody = z.infer<typeof PermissionRequestBodySchema>
