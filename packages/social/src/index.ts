export { createSocialSearch, DEFAULT_LIMIT, DEFAULT_MAX_REQUESTS } from './search.js'
export type { SocialConfig, SocialSearch, SocialSearchOptions } from './search.js'
export { createSocialSearchTool, SocialSearchInput, resolveSince } from './tool.js'
export { formatResult } from './format.js'
export { anonymousReddit, type RedditAuth } from './reddit-oauth.js'
export { canonicalUrl } from './urls.js'
export { scoreItem, rankItems } from './scoring.js'
export { dedupeScored } from './dedupe.js'
export { clusterItems } from './cluster.js'
export { createSourceLimiter, createBudget, SOURCE_INTERVALS_MS } from './limiter.js'
export {
  SocialItemSchema,
  SOURCE_IDS,
  systemClock,
  type Cluster,
  type FetchFn,
  type ScoredItem,
  type SocialClock,
  type SocialItem,
  type SocialResult,
  type SocialSource,
  type SourceId,
  type SourceReport,
  type WebHit,
  type WebSearchFn,
} from './types.js'
