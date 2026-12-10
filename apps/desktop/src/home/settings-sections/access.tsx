import { PermissionsPanel } from '../../permissions/PermissionsPanel.js'
import { SettingsCard } from '../settings-parts.js'
import type { SectionProps } from './types.js'

/** The macOS permissions as tiles with live status, a Grant button and a link to System Settings. */
export function AccessSection({ permissionsApi }: SectionProps) {
  if (permissionsApi === undefined) {
    return (
      <SettingsCard title="Not available here">
        <p class="s-dim">Permissions are managed in the SIRUS desktop app on a Mac.</p>
      </SettingsCard>
    )
  }
  return (
    <SettingsCard
      title="macOS permissions"
      hint="Checked again every few seconds"
      blurb="SIRUS only asks macOS when you press Grant. Turning one on lets SIRUS use it only where you also allow it."
    >
      <PermissionsPanel api={permissionsApi} />
    </SettingsCard>
  )
}
