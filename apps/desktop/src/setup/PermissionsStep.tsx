import type { AppClient, SetupPermissions } from '@sirus/app-api'
import { PermissionsPanel } from '../permissions/PermissionsPanel.js'
import { Async } from './Async.js'
import { useAsync } from './use-async.js'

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
  return (
    <>
      <p>{info.explanation}</p>
      {info.osPrompts && (
        <PermissionsPanel
          api={{
            check: () => client.computerPermissions(),
            request: (kind) => client.requestComputerPermission(kind),
            reset: () => client.resetComputerPermissions(),
          }}
        />
      )}
      <BlockedApps list={info.blockedApps} />
      <p class="setup-note">
        Using apps is {info.computerUse.enabled ? 'on' : 'off'}. You can change it in Settings. The
        helper is {info.computerUse.helperInstalled ? 'installed' : 'not installed'}.
      </p>
    </>
  )
}

/** Step 5: ask for each macOS permission (only when the user presses Grant), and the blocked apps. */
export function PermissionsStep({ client }: { readonly client: AppClient }) {
  const { state, reload } = useAsync(() => client.setup.permissions())
  return (
    <Async state={state} onRetry={reload}>
      {(info) => <Body client={client} info={info} />}
    </Async>
  )
}
