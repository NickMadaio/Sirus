import type { Settings, SetupSearch, SetupSearchBody } from '@sirus/app-api'
import { SirusError } from '@sirus/contracts'
import { SEARXNG_PROBE_URLS, detectSearxng } from '@sirus/web'
import type { FetchLike } from '@sirus/provider'
import type { ExecFn } from '@sirus/platform'

export const KEYS_NOTE =
  'Brave and Tavily keys are coming soon. They will be kept in your computer’s keychain, never in a file. ' +
  'Until then, SIRUS reads SIRUS_BRAVE_API_KEY or SIRUS_TAVILY_API_KEY from your environment if you set one.'

export const FALLBACK_NOTE =
  'With no SearXNG, SIRUS uses a keyless DuckDuckGo search. It needs the "uv" tool installed.'

/** An http(s) URL with no spaces, or a validation error. */
export function checkSearchUrl(input: string): string {
  const text = input.trim()
  try {
    const url = new URL(text)
    if (url.protocol === 'http:' || url.protocol === 'https:') return text.replace(/\/+$/, '')
  } catch {
    // fall through to the error below
  }
  throw new SirusError('validation', 'The SearXNG address must start with http:// or https://.')
}

async function uvReady(exec: ExecFn): Promise<boolean | undefined> {
  try {
    return (await exec('uv', ['--version'], { timeoutMs: 3000 })).code === 0
  } catch {
    return false
  }
}

interface SearchDeps {
  readonly fetch: FetchLike
  readonly exec: ExecFn
}

/** Look for a SearXNG (a given address, or the usual local ports) and see if the fallback can run. */
export async function checkSearch(
  deps: SearchDeps,
  settings: Settings,
  url?: string,
): Promise<SetupSearch> {
  const wanted = url === undefined || url.trim() === '' ? undefined : checkSearchUrl(url)
  const tried = wanted === undefined ? [...SEARXNG_PROBE_URLS] : [wanted]
  const foundUrl = await firstAnswering(deps, tried)
  const found = foundUrl !== undefined
  return {
    searxng: { found, ...(foundUrl === undefined ? {} : { url: foundUrl }), tried },
    fallback: {
      enabled: settings.search.ddgs,
      ready: await uvReady(deps.exec),
      note: FALLBACK_NOTE,
    },
    keys: { supported: false, note: KEYS_NOTE },
    current: {
      ...(settings.search.searxngUrl === undefined
        ? {}
        : { searxngUrl: settings.search.searxngUrl }),
      ddgs: settings.search.ddgs,
    },
  }
}

/** The first tried address that answers like a SearXNG, in order. */
async function firstAnswering(
  deps: SearchDeps,
  tried: readonly string[],
): Promise<string | undefined> {
  for (const address of tried) {
    if ((await detectSearxng({ fetch: deps.fetch, url: address })) !== undefined) return address
  }
  return undefined
}

/** The settings after the user's search choice. A blank address clears it. */
export function withSearchChoice(settings: Settings, body: SetupSearchBody): Settings {
  const raw = body.searxngUrl?.trim() ?? ''
  const searxngUrl = raw === '' ? undefined : checkSearchUrl(raw)
  return {
    ...settings,
    search: { ...(searxngUrl === undefined ? {} : { searxngUrl }), ddgs: body.ddgs },
  }
}
