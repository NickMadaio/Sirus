import type { AppClient, PermissionsCheck, SetupPermissions } from '@sirus/app-api'
import { useState } from 'preact/hooks'
import { Async } from './Async.js'
import { messageOf, useAsync } from './use-async.js'

function BlockedApps({ list }: { readonly list: SetupPermissions['blockedApps'] }) {
  return (
    <details class="setup-details">
      <summary>Apps SIRUS never touches (read-only)</summary>
      <p class="setup-note">
        Password managers, wallets and banking apps are blocked, and so are private browser windows.
      </p>
      <ul class="setup-chips">
        {[...list.appNames, ...list.bundleIds].map((name) => (
          <li key={name}>{name}</li>
        ))}
      </ul>
      <p class="setup-note">
        Also blocked by pattern: {list.bundlePatterns.length} app id patterns. Windows titled{' '}
        {list.titleMarkers.join(', ')} are skipped.
      </p>
    </details>
  )
}

function Body({ client, info }: { readonly client: AppClient; readonly info: SetupPermissions }) {
  const [result, setResult] = useState<PermissionsCheck | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const check = (): void => {
    setProblem(null)
    client.setup.checkPermissions().then(setResult, (error: unknown) => {
      setProblem(messageOf(error))
    })
  }
  return (
    <>
      <p>{info.explanation}</p>
      {info.items.length > 0 && (
        <ul class="setup-list">
          {info.items.map((item) => (
            <li key={item.id} class="setup-row">
              <span class="setup-row-main">
                <strong>{item.name}</strong>
                <small>{item.why}</small>
              </span>
            </li>
          ))}
        </ul>
      )}
      <BlockedApps list={info.blockedApps} />
      <p class="setup-note">
        Using apps is {info.computerUse.enabled ? 'on' : 'off'}. You can change it in Settings. The
        helper is {info.computerUse.helperInstalled ? 'installed' : 'not installed'}.
      </p>
      <div class="setup-actions">
        <button type="button" class="pill pill-quiet" disabled={!info.canCheck} onClick={check}>
          Check status
        </button>
        {!info.canCheck && <small class="setup-note">{info.checkNote}</small>}
      </div>
      {result?.status === 'checked' && (
        <p class="setup-ok" role="status">
          Accessibility: {result.accessibility ? 'granted' : 'not granted'}. Screen Recording:{' '}
          {result.screenRecording ? 'granted' : 'not granted'}. {result.note}
        </p>
      )}
      {result?.status === 'unavailable' && <p class="setup-note">{result.reason}</p>}
      {problem !== null && (
        <p class="setup-problem" role="alert">
          {problem}
        </p>
      )}
    </>
  )
}

/** Step 5: what the permissions are for, and the blocked apps. It never opens an OS prompt. */
export function PermissionsStep({ client }: { readonly client: AppClient }) {
  const { state, reload } = useAsync(() => client.setup.permissions())
  return (
    <Async state={state} onRetry={reload}>
      {(info) => <Body client={client} info={info} />}
    </Async>
  )
}
