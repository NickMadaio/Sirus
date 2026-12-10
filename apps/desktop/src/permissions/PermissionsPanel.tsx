import type { ComponentChildren } from 'preact'
import { BellIcon, EyeIcon } from '../ui/icons.js'
import { StarLit, StarOutline } from '../ui/icons-brand.js'
import { AccessibilityIcon, LockIcon } from '../ui/icons-settings.js'
import {
  PERMISSION_ROWS,
  rowView,
  statusLabel,
  type PermissionId,
  type PermissionRow,
} from './permission-model.js'
import type { PermissionsApi } from './types.js'
import { usePermissions, type PermissionsControl } from './use-permissions.js'

const ICONS: Readonly<Record<PermissionId, ComponentChildren>> = {
  accessibility: <AccessibilityIcon size={20} />,
  screenRecording: <EyeIcon size={20} />,
  notifications: <BellIcon size={20} />,
}

function PermissionTile({
  row,
  control,
}: {
  readonly row: PermissionRow
  readonly control: PermissionsControl
}) {
  const view = rowView(row.id, control.factsFor(row.id))
  const on = view.status === 'granted'
  const working = control.busy === row.id
  return (
    <li
      class={`tile perm-tile${on ? ' is-on' : ''}`}
      data-status={view.status}
      aria-label={row.name}
    >
      <span class="tile-icon" aria-hidden="true">
        {ICONS[row.id]}
      </span>
      <span class="tile-text">
        <span class="tile-title">{row.name}</span>
        <span class="tile-sub">{view.detail ?? row.why}</span>
        <span class="perm-status" role="status">
          {statusLabel(view.status)}
        </span>
      </span>
      <span class="perm-actions">
        {view.canGrant && (
          <button
            type="button"
            class="pill pill-accent"
            disabled={working}
            aria-label={`Grant ${row.name}`}
            onClick={() => {
              control.grant(row.id)
            }}
          >
            {working ? 'Asking…' : 'Grant'}
          </button>
        )}
        {view.canReset && (
          <button
            type="button"
            class="pill pill-quiet"
            disabled={control.busy === 'reset'}
            onClick={control.reset}
          >
            Reset and ask again
          </button>
        )}
        {view.canOpenSettings && control.canOpen && (
          <button
            type="button"
            class="pill pill-quiet"
            aria-label={`Open System Settings for ${row.name}`}
            onClick={() => {
              control.openSettings(row)
            }}
          >
            Open System Settings
          </button>
        )}
      </span>
      <span class="tile-mark" aria-hidden="true">
        {on ? <StarLit size={16} /> : <StarOutline size={16} />}
      </span>
    </li>
  )
}

/**
 * One tile per macOS permission SIRUS uses, with live status. Looking never prompts: only Grant
 * does. The same panel is used by setup and by Settings.
 */
export function PermissionsPanel({ api }: { readonly api: PermissionsApi }) {
  const control = usePermissions(api, PERMISSION_ROWS)
  return (
    <div class="perm-panel">
      <ul class="tile-grid perm-grid" aria-label="macOS permissions">
        {control.rows.map((row) => (
          <PermissionTile key={row.id} row={row} control={control} />
        ))}
      </ul>
      {control.problem !== null && (
        <p class="setup-problem" role="alert">
          {control.problem}
        </p>
      )}
      <p class="tile-foot">
        <LockIcon size={12} />
        <span>
          SIRUS asks macOS only when you press Grant. macOS lists SIRUS Helper for these; turn that
          one on.
        </span>
      </p>
    </div>
  )
}
