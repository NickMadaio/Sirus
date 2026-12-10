import type { NotifyHooks } from '../notify/notifier.js'

/** The privacy panes the shell knows how to open. */
export type PrivacyPane = 'accessibility' | 'screenRecording' | 'automation' | 'notifications'

/**
 * The hooks the Tauri shell wires up later. In a plain browser none exist, so
 * every call is optional and quietly does nothing.
 */
export interface SirusBridge {
  readonly config?: { readonly baseUrl: string; readonly token: string }
  /** The core's address as the desktop shell reports it. */
  readonly core?: { readonly coreUrl: string; readonly token: string }
  readonly hide?: () => void
  readonly showChatBar?: () => void
  readonly toggleChatbar?: () => void
  readonly openHome?: (sessionId?: string) => void
  /** Native notifications. Only the home window uses them. */
  readonly notify?: NotifyHooks
  /** The display name of a companion app that owns the chat bar now, else null. */
  readonly chatbarClaim?: () => Promise<string | null>
  /** Show the brain's folder in Finder or Explorer. The shell asks the core where it is. */
  readonly openBrainFolder?: () => Promise<void>
  /** Show a project's folder in Finder or Explorer. Absent where the shell cannot. */
  readonly revealFolder?: (path: string) => Promise<void>
  /** Open System Settings at Screen Recording (macOS). Absent where the shell cannot. */
  readonly openScreenSettings?: () => Promise<void>
  /** Open System Settings at a privacy pane (macOS). Absent where the shell cannot. */
  readonly openPrivacySettings?: (pane: PrivacyPane) => Promise<void>
  /** Ask the system for a folder (a native dialog). Absent where the shell has none. */
  readonly pickFolder?: () => Promise<string | null>
}

declare global {
  interface Window {
    __SIRUS__?: SirusBridge
  }
}

/** Dispatched on `window` by the shell bridge each time the chat bar window is shown. */
export const CHATBAR_SHOWN_EVENT = 'sirus:chatbar-shown'

export const bridge = (): SirusBridge => window.__SIRUS__ ?? {}

/** The connection settings, from `config` or, failing that, the shell's `core`. */
export function coreConfig(
  hooks: SirusBridge,
): { readonly baseUrl: string; readonly token: string } | undefined {
  if (hooks.config !== undefined) return hooks.config
  return hooks.core === undefined
    ? undefined
    : { baseUrl: hooks.core.coreUrl, token: hooks.core.token }
}

export function homeUrl(sessionId: string | null, search = window.location.search): string {
  const params = new URLSearchParams(search)
  const keep = new URLSearchParams()
  for (const key of ['mock', 'speed']) {
    const value = params.get(key)
    if (value !== null) keep.set(key, value)
  }
  if (sessionId !== null) keep.set('session', sessionId)
  const query = keep.toString()
  return `index.html${query === '' ? '' : `?${query}`}`
}
