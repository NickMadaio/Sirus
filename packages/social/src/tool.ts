import { z } from 'zod'
import { defineTool, toolError, toolOk, type ToolDefinition } from '@sirus/contracts'
import { formatResult, socialLinks } from './format.js'
import type { SocialSearch } from './search.js'
import { SOURCE_IDS, systemClock, type SocialClock, type SocialResult } from './types.js'

const DAY_MS = 86_400_000
const RANGE_DAYS = { day: 1, week: 7, month: 30, year: 365 } as const
const RANGE_NAMES = ['day', 'week', 'month', 'year'] as const

export const SocialSearchInput = z.strictObject({
  query: z.string().trim().min(1).max(300).describe('The topic to look up'),
  sources: z
    .array(z.enum(SOURCE_IDS))
    .min(1)
    .optional()
    .describe('Which of hn, reddit, youtube, x; default is every enabled one'),
  since: z
    .union([
      z.enum(RANGE_NAMES),
      z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}/)
        .refine((value) => !Number.isNaN(Date.parse(value)), 'must be a valid ISO date'),
    ])
    .default('month')
    .describe('Only newer than this: day, week, month, year or an ISO date'),
  limit: z.number().int().min(1).max(30).default(10).describe('Most threads to show (1 to 30)'),
})

/** Resolve `since` (a range name or an ISO date) to a date. */
export function resolveSince(since: string, now: number): Date {
  if (!Object.hasOwn(RANGE_DAYS, since)) return new Date(since)
  return new Date(now - RANGE_DAYS[since as keyof typeof RANGE_DAYS] * DAY_MS)
}

export function createSocialSearchTool(
  social: SocialSearch,
  clock: SocialClock = systemClock,
): ToolDefinition<z.infer<typeof SocialSearchInput>, SocialResult> {
  return defineTool({
    name: 'social_search',
    description:
      'What people are saying about a topic on Hacker News, Reddit, YouTube transcripts (and X if enabled). Returns themed, numbered threads with URLs.',
    inputSchema: SocialSearchInput,
    tier: 'auto',
    sideEffects: 'external',
    timeoutMs: 120_000,
    async run(input, ctx) {
      const result = await social.search(input.query, {
        since: resolveSince(input.since, clock.now()),
        limit: input.limit,
        signal: ctx.signal,
        ...(input.sources === undefined ? {} : { sources: input.sources }),
      })
      const answered = result.reports.some((r) => r.status === 'ok')
      const text = formatResult(result, input.limit)
      if (!answered && result.reports.some((r) => r.status === 'failed')) {
        return toolError('tool_failed', 'No social source answered.', {
          content: text,
          untrusted: true,
        })
      }
      return toolOk(text, {
        untrusted: true,
        data: { ...result, links: socialLinks(result, input.limit) },
      })
    },
  })
}
