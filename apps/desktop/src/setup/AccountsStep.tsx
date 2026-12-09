import type { AppClient, SetupAccounts } from '@sirus/app-api'
import { useState } from 'preact/hooks'
import { Async } from './Async.js'
import { messageOf, useAsync } from './use-async.js'

function Body({
  client,
  initial,
}: {
  readonly client: AppClient
  readonly initial: SetupAccounts
}) {
  const [accounts, setAccounts] = useState(initial)
  const [problem, setProblem] = useState<string | null>(null)
  const toggle = (enabled: boolean): void => {
    setProblem(null)
    client.setup.applyAccounts({ socialX: enabled }).then(setAccounts, (error: unknown) => {
      setProblem(messageOf(error))
    })
  }
  return (
    <>
      <ul class="setup-list">
        <li class="setup-row">
          <span class="setup-row-main">
            <strong>X (Twitter)</strong>
            <small>{accounts.x.note}</small>
          </span>
          <label class="switch">
            <input
              type="checkbox"
              role="switch"
              aria-label="Include X in social search"
              checked={accounts.x.enabled}
              onChange={(e) => {
                toggle(e.currentTarget.checked)
              }}
            />
            <span>{accounts.x.enabled ? 'On' : 'Off'}</span>
          </label>
        </li>
        <li class="setup-row">
          <span class="setup-row-main">
            <strong>Reddit app (OAuth)</strong>
            <small>{accounts.reddit.note}</small>
          </span>
          <span class="setup-tag">Later</span>
        </li>
        <li class="setup-row">
          <span class="setup-row-main">
            <strong>Cloud models</strong>
            <small>{accounts.cloud.note}</small>
          </span>
          <span class="setup-tag">Later</span>
        </li>
      </ul>
      {problem !== null && (
        <p class="setup-problem" role="alert">
          {problem}
        </p>
      )}
    </>
  )
}

/** Step 4: every account is off; X can be switched on, the rest are placeholders. */
export function AccountsStep({ client }: { readonly client: AppClient }) {
  const { state, reload } = useAsync(() => client.setup.accounts())
  return (
    <Async state={state} onRetry={reload}>
      {(data) => <Body client={client} initial={data} />}
    </Async>
  )
}
