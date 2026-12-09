# @sirus/social

`social_search`: "what are people saying about X" across Hacker News, Reddit and YouTube
transcripts, with X (Twitter) opt-in and off by default. No keys needed.

```ts
const social = createSocialSearch({ fetch, webSearch, x: { enabled: false } })
const tool = createSocialSearchTool(social) // tier auto, sideEffects external, untrusted output
```

## Sources

| Source    | Route                                                                                                                                          |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `hn`      | Algolia API (stories, then comments to fill a short list), `numericFilters` for `since`                                                        |
| `reddit`  | public `search.json`, then `search.rss`, then `site:reddit.com` through `webSearch`; 429/403 fall through                                      |
| `youtube` | `site:youtube.com` through `webSearch`, then the watch page's caption track (best effort; items without one carry a note)                      |
| `x`       | only with `x.enabled`: `site:x.com` through `webSearch`. Disabled means x.com and twitter.com are never contacted (the transport refuses them) |

`fetch` and `webSearch` are injected, so this package does not depend on `@sirus/web`.

## Limits

Per-source limiters with an injected clock: HN 1 request/s, Reddit 1 per 2 s, YouTube 1/s.
One query spends at most `maxRequestsPerQuery` (default 16) fetches and web searches.
The User-Agent names SIRUS and nothing personal.

## Ranking

`relevance x (0.4 + 0.35 x engagement + 0.25 x recency)`; engagement is log-scaled per source,
recency halves every 14 days, relevance is the share of query terms found (title counts more).
Zero-relevance hits are dropped. Dedupe is per source (canonical thread URL, then Jaccard over
word shingles); the same story on two platforms is kept and joined by clustering (term overlap,
or the same linked URL). No model is involved.

## Credits

The ranking idea (engagement, relevance and freshness, then duplicate clustering) and the
adapter-per-source layout follow
[`mvanhorn/last30days-skill`](https://github.com/mvanhorn/last30days-skill) (MIT); the anonymous
Reddit approach (JSON with a descriptive User-Agent and 1 to 2 s throttling, OAuth as an
upgrade) follows [`eliasbiondo/reddit-mcp-server`](https://github.com/eliasbiondo/reddit-mcp-server)
(MIT). Both were re-implemented from their public descriptions, not copied.

## Not done

Reddit OAuth is an interface stub only (`RedditAuth`, `reddit-oauth.ts`); it is not wired in.
The X API and logged-in routes (D-12 steps 2 and 3) are not built.

## Live check

`SIRUS_LIVE_SOCIAL=1 pnpm vitest run packages/social/src/social.live.test.ts` sends one HN and
one Reddit request (plus the Reddit fallbacks if blocked).
