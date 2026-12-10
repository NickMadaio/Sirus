import type { PrivacyPane } from '../ui/bridge.js'

export type PermissionId = 'accessibility' | 'screenRecording' | 'notifications'

export type PermissionStatus =
  | 'checking'
  | 'granted'
  | 'not_granted'
  | 'needs_restart'
  | 'unavailable'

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
  readonly detail?: string
}

/** macOS reads Screen Recording once per process, so a grant made later needs a restart. */
const NEEDS_RESTART: readonly PermissionId[] = ['screenRecording']

export function rowView(id: PermissionId, facts: PermissionFacts): RowView {
  if (facts.reason !== undefined && facts.granted === undefined) {
    return { status: 'unavailable', canGrant: false, canOpenSettings: false, detail: facts.reason }
  }
  if (facts.granted === undefined) {
    return { status: 'checking', canGrant: false, canOpenSettings: false }
  }
  if (facts.granted) return { status: 'granted', canGrant: false, canOpenSettings: false }
  const restart = facts.returnedFromSettings === true && NEEDS_RESTART.includes(id)
  return {
    status: restart ? 'needs_restart' : 'not_granted',
    canGrant: facts.denied !== true,
    canOpenSettings: true,
  }
}

const LABELS: Readonly<Record<PermissionStatus, string>> = {
  checking: 'Checking…',
  granted: 'Granted',
  not_granted: 'Not granted',
  needs_restart: 'Needs restart',
  unavailable: 'Unavailable',
}

export const statusLabel = (status: PermissionStatus): string => LABELS[status]
