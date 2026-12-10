import type { PrivacyPane } from '../ui/bridge.js'

export type PermissionId = 'accessibility' | 'screenRecording' | 'notifications'

export type PermissionStatus = 'checking' | 'granted' | 'not_granted' | 'unavailable'

export interface PermissionRow {
  readonly id: PermissionId
  readonly name: string
  readonly why: string
  /** The System Settings pane that holds its switch. */
  readonly pane: PrivacyPane
}

/** One row per permission SIRUS can use. Nothing here is asked until the user presses Grant. */
export const PERMISSION_ROWS: readonly PermissionRow[] = [
  {
    id: 'accessibility',
    name: 'Accessibility',
    why: 'Lets SIRUS read and click controls in apps you approve.',
    pane: 'accessibility',
  },
  {
    id: 'screenRecording',
    name: 'Screen Recording',
    why: 'Lets SIRUS read the text on your screen when you ask it to.',
    pane: 'screenRecording',
  },
  {
    id: 'notifications',
    name: 'Notifications',
    why: 'Tells you when a chat needs you or has finished.',
    pane: 'notifications',
  },
]

/** What the page knows about one permission right now. */
export interface PermissionFacts {
  /** True, false, or undefined before the first answer. */
  readonly granted: boolean | undefined
  /** The user opened System Settings and then came back to SIRUS. */
  readonly returnedFromSettings?: boolean
  /** macOS already said no, so it will not ask again. */
  readonly denied?: boolean
  /** Why it cannot be looked at (not a Mac, no helper). */
  readonly reason?: string
}

export interface RowView {
  readonly status: PermissionStatus
  readonly canGrant: boolean
  readonly canOpenSettings: boolean
  /** Offer "Reset and ask again": a switch the user turned on is not being honoured. */
  readonly canReset: boolean
  readonly detail?: string
}

const SYSTEM_PERMISSIONS: readonly PermissionId[] = ['accessibility', 'screenRecording']

/**
 * Shown when the user went to System Settings and came back, yet it is still off. macOS ties a
 * grant to the app's code signature, so after SIRUS is rebuilt an old, still-lit switch no longer
 * counts.
 */
export const STALE_GRANT_HINT =
  'Turn on SIRUS Helper (not SIRUS) in System Settings. If it already looks on, macOS may be remembering an older build: switch it off and on, or press Reset and ask again.'

export function rowView(id: PermissionId, facts: PermissionFacts): RowView {
  if (facts.reason !== undefined && facts.granted === undefined) {
    return {
      status: 'unavailable',
      canGrant: false,
      canOpenSettings: false,
      canReset: false,
      detail: facts.reason,
    }
  }
  if (facts.granted === undefined) {
    return { status: 'checking', canGrant: false, canOpenSettings: false, canReset: false }
  }
  if (facts.granted) {
    return { status: 'granted', canGrant: false, canOpenSettings: false, canReset: false }
  }
  const stale = facts.returnedFromSettings === true && SYSTEM_PERMISSIONS.includes(id)
  return {
    status: 'not_granted',
    canGrant: facts.denied !== true,
    canOpenSettings: true,
    canReset: stale,
    ...(stale ? { detail: STALE_GRANT_HINT } : {}),
  }
}

const LABELS: Readonly<Record<PermissionStatus, string>> = {
  checking: 'Checking…',
  granted: 'Granted',
  not_granted: 'Not granted',
  unavailable: 'Unavailable',
}

export const statusLabel = (status: PermissionStatus): string => LABELS[status]
