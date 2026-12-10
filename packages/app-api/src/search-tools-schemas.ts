import { z } from 'zod'

export const SEARCH_TOOLS_STATUSES = ['missing', 'downloading', 'ready', 'error'] as const
export const SearchToolsStatusSchema = z.enum(SEARCH_TOOLS_STATUSES)
export type SearchToolsStatus = z.infer<typeof SearchToolsStatusSchema>

/** How far the download is. `totalBytes` is absent until the server says how big the file is. */
export const SearchToolsProgressSchema = z.object({
  phase: z.enum(['download', 'verify', 'extract']),
  receivedBytes: z.number().int().nonnegative(),
  totalBytes: z.number().int().nonnegative().optional(),
})
export type SearchToolsProgress = z.infer<typeof SearchToolsProgressSchema>

/**
 * SIRUS's optional local search tools (a pinned `uv`, which then runs `ddgs`). `enabled` is the
 * settings switch `search.ddgs`. The download starts only from `POST /api/search/tools/install`.
 */
export const SearchToolsInfoSchema = z.object({
  status: SearchToolsStatusSchema,
  enabled: z.boolean(),
  /** The uv version once installed. */
  version: z.string().optional(),
  progress: SearchToolsProgressSchema.optional(),
  /** Plain words for the app to show when `status` is `error`. */
  error: z.string().optional(),
})
export type SearchToolsInfo = z.infer<typeof SearchToolsInfoSchema>
