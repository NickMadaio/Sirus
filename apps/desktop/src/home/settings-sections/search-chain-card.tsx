import { SEARCH_KEY_PROVIDERS, type Settings } from '@sirus/app-api'
import type { ComponentChildren } from 'preact'
import { SettingsCard } from '../settings-parts.js'
import { DownloadStatus } from './download-status.js'
import {
  STATE_LABELS,
  browserReady,
  browserSearchState,
  keylessState,
  localToolsState,
  ownKeyState,
  searxngState,
  type ChainFacts,
  type SourceState,
} from './search-chain-state.js'
import { SearchKeyRow } from './search-key-row.js'
import { ToggleRow } from './toggle-row.js'
import { useSearchKeys } from './use-search-keys.js'
import type { WebApi } from './types.js'

interface RowProps {
  readonly step: number
  readonly title: string
  readonly state: SourceState
  readonly children?: ComponentChildren
}

/** One source in the order SIRUS tries them: its place, name, state, and whatever controls it has. */
function SourceRow({ step, title, state, children }: RowProps) {
  return (
    <li class="src">
      <div class="src-head">
        <span class="src-step" aria-hidden="true">
          {step}
        </span>
        <span class="src-title">{title}</span>
        <span class={`src-state src-${state}`}>{STATE_LABELS[state]}</span>
      </div>
      {children !== undefined && <div class="src-body">{children}</div>}
    </li>
  )
}

interface Props {
  readonly draft: Settings
  readonly onChange: (next: Settings) => void
  readonly web: WebApi | undefined
}

const withSearch = (draft: Settings, patch: Partial<Settings['search']>): Settings => ({
  ...draft,
  search: { ...draft.search, ...patch },
})

/** The search order in plain words, with each source's switch and state. The first that answers wins. */
export function SearchChainCard({ draft, onChange, web }: Props) {
  const keys = useSearchKeys(web?.client)
  const facts: ChainFacts = {
    draft,
    keys: keys.flags,
    browser: web?.browser ?? null,
    tools: web?.searchTools ?? null,
  }
  const tools = web?.searchTools ?? null
  const ready = browserReady(facts.browser)
  return (
    <SettingsCard
      title="Search"
      blurb="SIRUS asks these in order and uses the first one that answers."
    >
      <ol class="src-list">
        <SourceRow step={1} title="SearXNG, if you run one" state={searxngState(draft)} />
        <SourceRow step={2} title="Your own search key" state={ownKeyState(facts)}>
          <ul class="key-list">
            {SEARCH_KEY_PROVIDERS.map((provider) => (
              <SearchKeyRow key={provider} provider={provider} keys={keys} />
            ))}
          </ul>
          <small class="src-hint">
            Keys are kept in your computer&apos;s secure keychain, never in a file.
          </small>
        </SourceRow>
        <SourceRow step={3} title="Tavily without a key" state={keylessState(facts)}>
          <ToggleRow
            label="Use Tavily without a key"
            hint="On by default. When no key, SearXNG or local search tool answers first, your search words go to Tavily, a cloud service. Free and rate-limited."
            on={draft.search.cloudKeyless !== false}
            onChange={(on) => {
              onChange(withSearch(draft, { cloudKeyless: on }))
            }}
          />
        </SourceRow>
        <SourceRow step={4} title="Local search tools" state={localToolsState(facts)}>
          <ToggleRow
            label="Use local search tools"
            hint="Runs on this Mac once installed, and is tried before Tavily. Only the search itself goes out, to DuckDuckGo."
            on={draft.search.ddgs}
            onChange={(on) => {
              onChange(withSearch(draft, { ddgs: on }))
            }}
          />
          {web !== undefined && (
            <DownloadStatus
              info={tools}
              on={draft.search.ddgs}
              installLabel="Install (about 100 MB)"
              readyLabel="Ready"
              removeBody="Removes the local search tools. You can install them again later."
              onInstall={async () => {
                await web.client.searchTools.install()
                await web.refresh()
              }}
              onRemove={async () => {
                await web.client.searchTools.remove()
                await web.refresh()
              }}
            />
          )}
        </SourceRow>
        <SourceRow step={5} title="Search through the browser" state={browserSearchState(facts)}>
          <ToggleRow
            label="Search through the browser as a last resort"
            hint="Slow and limited. Used only when nothing else answers."
            on={draft.search.browserFallback !== false}
            disabled={!ready}
            onChange={(on) => {
              onChange(withSearch(draft, { browserFallback: on }))
            }}
          />
          {!ready && (
            <small class="src-hint">Needs the browser above to be installed and ready.</small>
          )}
        </SourceRow>
        <SourceRow step={6} title="Wikipedia and quick answers" state="on">
          <small class="src-hint">Always on. Good for facts, not for news.</small>
        </SourceRow>
      </ol>
    </SettingsCard>
  )
}
