import { z } from 'zod'

export const BROWSER_STATUSES = ['missing', 'downloading', 'ready', 'error'] as const
export const BrowserStatusSchema = z.enum(BROWSER_STATUSES)
export type BrowserStatus = z.infer<typeof BrowserStatusSchema>

/** How far a download is. `totalBytes` is absent until the server says how big the file is. */
export const BrowserProgressSchema = z.object({
  phase: z.enum(['manifest', 'download', 'verify', 'extract']),
  receivedBytes: z.number().int().nonnegative(),
  totalBytes: z.number().int().nonnegative().optional(),
})
export type BrowserProgress = z.infer<typeof BrowserProgressSchema>

/**
 * SIRUS's own browser: whether the user turned it on (`enabled`, from settings) and where the
 * download stands. Chromium is fetched only after `enabled` is true and the user asks for it.
 */
export const BrowserInfoSchema = z.object({
  status: BrowserStatusSchema,
  enabled: z.boolean(),
  version: z.string().optional(),
  progress: BrowserProgressSchema.optional(),
  /** Plain words for the app to show when `status` is `error`. */
  error: z.string().optional(),
})
export type BrowserInfo = z.infer<typeof BrowserInfoSchema>
