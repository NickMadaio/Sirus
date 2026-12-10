import { DEFAULT_PERMISSION_MODE, type PermissionMode } from '@sirus/contracts'

export interface ModeInfo {
  readonly id: PermissionMode
  /** The plain-language name the UI shows. */
  readonly label: string
  /** One line about what the mode asks and what it runs. */
  readonly blurb: string
}

/** The five modes in the order the menu and Settings list them: asking most first. */
export const MODES: readonly ModeInfo[] = [
  {
    id: 'ask',
    label: 'Ask every time',
    blurb:
      'Asks before every action, even reading a page. In apps, asks for each app and before any send, delete, submit, payment or settings change.',
  },
  {
    id: 'smart',
    label: 'Ask for changes',
    blurb:
      'Reads the web and your files freely. Asks before changing things. In apps, asks once per app, then only before payments and deleting.',
  },
  {
    id: 'edits',
    label: 'Auto-accept edits',
    blurb: 'Also changes files in the project folder and saves memories without asking.',
  },
  {
    id: 'plan',
    label: 'Plan only',
    blurb: 'Looks around and writes a plan. Changes nothing until you press Start.',
  },
  {
    id: 'auto',
    label: "Don't ask",
    blurb:
      'Runs everything without asking, except passwords, your keychain and outside the project folder. In apps, only payment buttons it can recognise ask.',
  },
]

const INFO: Readonly<Record<PermissionMode, ModeInfo>> = Object.fromEntries(
  MODES.map((mode) => [mode.id, mode]),
) as Record<PermissionMode, ModeInfo>

export function modeInfo(mode: PermissionMode): ModeInfo {
  return INFO[mode]
}

/** What Shift+Tab steps through: smart, edits, plan, auto, ask, and round to smart again. */
const CYCLE: readonly PermissionMode[] = ['smart', 'edits', 'plan', 'auto', 'ask']

export function nextMode(mode: PermissionMode): PermissionMode {
  const at = CYCLE.indexOf(mode)
  return CYCLE[(at + 1) % CYCLE.length] ?? DEFAULT_PERMISSION_MODE
}

/** What a chat runs in: its own mode, else the default from settings, else `smart`. */
export function effectiveMode(
  chat: PermissionMode | undefined,
  defaultMode: PermissionMode | undefined,
): PermissionMode {
  return chat ?? defaultMode ?? DEFAULT_PERMISSION_MODE
}

/**
 * The mode "Start" switches a planned chat to: the default, or `edits` when the chat was in
 * `edits` before it went to plan. The default is never `plan` itself.
 */
export function modeAfterPlan(
  before: PermissionMode | undefined,
  defaultMode: PermissionMode | undefined,
): PermissionMode {
  if (before === 'edits') return 'edits'
  const fallback = defaultMode ?? DEFAULT_PERMISSION_MODE
  return fallback === 'plan' ? DEFAULT_PERMISSION_MODE : fallback
}

/** The modes the approval card offers: only the ones that would have run the call. */
const OFFERED: readonly PermissionMode[] = ['edits', 'auto']

export function offeredModes(
  runsIn: readonly PermissionMode[] | undefined,
  current: PermissionMode,
): readonly PermissionMode[] {
  return OFFERED.filter((mode) => mode !== current && runsIn?.includes(mode) === true)
}

/** What SIRUS never does for itself, in any mode. Shown in Settings under "Always protected". */
export const ALWAYS_PROTECTED: readonly string[] = [
  "Changing anything outside a project's folder, or SIRUS's own data",
  'Password, one-time code, card and file fields on web pages',
  "Reading SIRUS's keychain entries from a command",
  'Private and local network addresses you did not type',
  'Payments and purchases in apps, which ask in every mode',
  'Operating SIRUS itself, and apps on the never-use list (password managers, banking)',
]
