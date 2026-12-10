import type { AppClient, SetupSearch } from '@sirus/app-api'
import { useState } from 'preact/hooks'
import { ChoiceCard, ChoiceGrid } from '../home/settings-parts.js'
import { Monogram } from '../ui/Monogram.js'
import { Async } from './Async.js'
import { messageOf, useAsync } from './use-async.js'

function Body({ client, initial }: { readonly client: AppClient; readonly initial: SetupSearch }) {
  const [result, setResult] = useState(initial)
  const [url, setUrl] = useState(initial.searxng.url ?? initial.current.searxngUrl ?? '')
  const [ddgs, setDdgs] = useState(initial.current.ddgs)
  const [saved, setSaved] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)

  const fail = (error: unknown): void => {
    setProblem(messageOf(error))
  }
  const check = (): void => {
    setProblem(null)
    client.setup.search(url.trim() === '' ? undefined : url.trim()).then(setResult, fail)
  }
  const save = (): void => {
    setProblem(null)
    client.setup.applySearch({ searxngUrl: url.trim(), ddgs }).then((next) => {
      setResult(next)
      setSaved(true)
    }, fail)
  }

  return (
    <>
      <h3 class="setup-h">SearXNG</h3>
      <p class="setup-row">
        <span class={`dot ${result.searxng.found ? 'dot-ok' : 'dot-off'}`} aria-hidden="true" />
        <span class="setup-row-main">
          {result.searxng.found ? (
            <strong>Found at {result.searxng.url}</strong>
          ) : (
            <strong>Not found</strong>
          )}
          <small>Looked at {result.searxng.tried.join(', ')}</small>
        </span>
      </p>
      <label class="field">
        <span class="field-label">SearXNG address (optional)</span>
        <input
          type="url"
          value={url}
          placeholder="http://127.0.0.1:8888"
          onInput={(e) => {
            setUrl(e.currentTarget.value)
            setSaved(false)
          }}
        />
        <small>Leave it blank and SIRUS looks on the usual local ports each time.</small>
      </label>
      <h3 class="setup-h">Keyless fallback</h3>
      <ChoiceGrid>
        <ChoiceCard
          kind="checkbox"
          checked={ddgs}
          onChange={(on) => {
            setDdgs(on)
            setSaved(false)
          }}
          icon={<Monogram letter="D" rgb="159 224 180" />}
          title="Use the local DuckDuckGo search tools once they are installed"
        />
      </ChoiceGrid>
      <p class="setup-note">
        {result.fallback.note}{' '}
        {result.fallback.ready === true
          ? 'The local search tools are installed.'
          : 'The local search tools are not installed yet (Settings, Search).'}
      </p>
      <h3 class="setup-h">API keys</h3>
      <p class="setup-note">Coming soon. {result.keys.note}</p>
      <div class="setup-actions">
        <button type="button" class="pill pill-quiet" onClick={check}>
          Check address
        </button>
        <button type="button" class="pill pill-accent" onClick={save}>
          {saved ? 'Saved' : 'Save these choices'}
        </button>
      </div>
      {problem !== null && (
        <p class="setup-problem" role="alert">
          {problem}
        </p>
      )}
    </>
  )
}

/** Step 3: check for SearXNG, choose the fallback. */
export function SearchStep({ client }: { readonly client: AppClient }) {
  const { state, reload } = useAsync(() => client.setup.search())
  return (
    <Async state={state} onRetry={reload}>
      {(data) => <Body client={client} initial={data} />}
    </Async>
  )
}
