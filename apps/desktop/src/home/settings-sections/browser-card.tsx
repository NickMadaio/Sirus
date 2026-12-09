import type { Settings } from '@sirus/app-api'
import { SettingsCard } from '../settings-parts.js'
import { DownloadStatus } from './download-status.js'
import { ToggleRow } from './toggle-row.js'
import type { WebApi } from './types.js'

interface Props {
  readonly draft: Settings
  readonly onChange: (next: Settings) => void
  readonly web: WebApi | undefined
}

export const BROWSER_HINT =
  'Reads pages that need JavaScript and can click through sites. Asks before submitting anything. Never types passwords.'

/** SIRUS's own headless browser: the switch (a draft), then its download. */
export function BrowserCard({ draft, onChange, web }: Props) {
  const on = draft.browser?.enabled === true
  const info = web?.browser ?? null
  const version = info?.version
  return (
    <SettingsCard title="Browser">
      <ToggleRow
        label="Let SIRUS use its own browser"
        hint={BROWSER_HINT}
        on={on}
        onChange={(next) => {
          onChange({ ...draft, browser: { enabled: next } })
        }}
      />
      {web !== undefined && (
        <DownloadStatus
          info={info}
          on={on}
          installLabel="Install browser (about 110 MB)"
          readyLabel={version === undefined ? 'Ready' : `Ready · Chromium ${version}`}
          removeBody="Removes the browser and its saved logins/cookies."
          onInstall={async () => {
            await web.client.browser.install()
            await web.refresh()
          }}
          onRemove={async () => {
            await web.client.browser.remove()
            await web.refresh()
          }}
        />
      )}
    </SettingsCard>
  )
}
