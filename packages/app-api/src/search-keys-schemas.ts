import { z } from 'zod'

/** The search services that take the user's own key, in the order the search tries them. */
export const SEARCH_KEY_PROVIDERS = ['brave', 'tavily', 'exa'] as const
export const SearchKeyProviderSchema = z.enum(SEARCH_KEY_PROVIDERS)
export type SearchKeyProvider = z.infer<typeof SearchKeyProviderSchema>

/** Whether a key is saved. The key itself is never sent back, by any route. */
export const SearchKeyStatusSchema = z.object({
  provider: SearchKeyProviderSchema,
  set: z.boolean(),
})
export type SearchKeyStatus = z.infer<typeof SearchKeyStatusSchema>

/** Printable characters only, no spaces: what an API key looks like. */
export const PutSearchKeyBodySchema = z.object({
  key: z
    .string()
    .min(8)
    .max(512)
    .regex(/^[\x21-\x7e]+$/, 'A key has no spaces or unusual characters.'),
})
export type PutSearchKeyBody = z.infer<typeof PutSearchKeyBodySchema>
