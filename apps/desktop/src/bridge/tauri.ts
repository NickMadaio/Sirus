import type { NotifyHooks, PermissionState } from '../notify/notifier.js'
import { CHATBAR_SHOWN_EVENT, type SirusBridge } from '../ui/bridge.js'

/** The slice of the Tauri API the bridge needs; injectable so tests need no shell. */
export interface TauriDeps {
  readonly invoke: <T>(command: string, args?: Record<string, unknown>) => Promise<T>
  readonly listen: (event: string, handler: (payload: unknown) => void) => Promise<unknown>
}

interface CoreInfo {
  readonly coreUrl: string
  readonly token: string
}

const SHOWN = 'sirus://chatbar-shown'
const HIDDEN = 'sirus://chatbar-hidden'
const OPEN_SESSION = 'sirus://open-session'
const SHORTCUT_ERROR = 'sirus://shortcut-error'
/** Transparent room around the card for its shadow: 32 above, 56 below (see chatbar.css). */
const CHATBAR_PADDING = 88

export function inTauri(target: Window = window): boolean {
  return '__TAURI_INTERNALS__' in target
}

async function loadDeps(): Promise<TauriDeps> {
  const [core, event] = await Promise.all([
    import('@tauri-apps/api/core'),
    import('@tauri-apps/api/event'),
  ])
  return {
    invoke: core.invoke,
    listen: (name, handler) =>
      event.listen(name, (e) => {
        handler(e.payload)
      }),
  }
}

/** Fire and forget: a hook that fails must never break the page. */
function quiet(work: Promise<unknown>): void {
  work.catch(() => undefined)
}

function isCoreInfo(value: unknown): value is CoreInfo {
  if (typeof value !== 'object' || value === null) return false
  const record = value as Record<string, unknown>
  return typeof record.coreUrl === 'string' && typeof record.token === 'string'
}

async function readCore(deps: TauriDeps): Promise<CoreInfo | undefined> {
  try {
    const info = await deps.invoke<unknown>('core_info')
    return isCoreInfo(info) ? info : undefined
  } catch {
    return undefined
  }
}

/** The folder dialog's answer: a path, or null for a cancel. Anything else is refused. */
async function askForFolder(deps: TauriDeps): Promise<string | null> {
  const answer = await deps.invoke<unknown>('pick_folder')
  if (answer === null || answer === undefined) return null
  if (typeof answer === 'string' && answer.trim() !== '') return answer
  throw new Error('The folder dialog gave an answer SIRUS could not read.')
}

function buildNotify(deps: TauriDeps): NotifyHooks {
  return {
    permission: () => deps.invoke<PermissionState>('notify_permission'),
    requestPermission: () => deps.invoke<PermissionState>('notify_request_permission'),
    appFocused: () => deps.invoke<boolean>('app_focused'),
    show: ({ title, body, sessionId }) => deps.invoke('notify_show', { title, body, sessionId }),
    onOpenSession: (handler) => {
      quiet(
        deps.listen(OPEN_SESSION, (payload) => {
          if (typeof payload === 'string' && payload !== '') handler(payload)
        }),
      )
    },
  }
}

/** The hooks the UI calls (see SirusBridge), backed by the Rust commands. */
export function buildBridge(deps: TauriDeps, core: CoreInfo | undefined): SirusBridge {
  const toggle = (): void => {
    quiet(deps.invoke('toggle_chatbar'))
  }
  return {
    ...(core === undefined ? {} : { core, config: { baseUrl: core.coreUrl, token: core.token } }),
    hide: () => {
      quiet(deps.invoke('hide_window'))
    },
    showChatBar: toggle,
    toggleChatbar: toggle,
    openHome: () => {
      quiet(deps.invoke('open_home'))
    },
    chatbarClaim: async () => {
      try {
        const owner = await deps.invoke<unknown>('chatbar_claim')
        return typeof owner === 'string' && owner !== '' ? owner : null
      } catch {
        return null
      }
    },
    openBrainFolder: () => deps.invoke<undefined>('open_brain_folder'),
    pickFolder: () => askForFolder(deps),
    revealFolder: (path) => deps.invoke<undefined>('reveal_folder', { path }),
    openScreenSettings: () => deps.invoke<undefined>('open_screen_settings'),
    openPrivacySettings: (pane) => deps.invoke<undefined>('open_privacy_settings', { pane }),
    notify: buildNotify(deps),
  }
}

function focusInput(doc: Document): void {
  doc.querySelector<HTMLElement>('input, textarea')?.focus()
}

/** True while a menu or list popover is open: focus then belongs to it, not to the field. */
function menuHasFocus(doc: Document): boolean {
  const active = doc.activeElement
  return active !== null && active.closest('[role="menu"], [role="listbox"]') !== null
}

/**
 * The chat bar is a non-activating panel: focus can arrive late or be lost right after it
 * appears (about 1 show in 3 in the spike). Focus on show, and re-focus on blur while shown.
 */
function keepChatbarFocused(deps: TauriDeps, target: Window): void {
  let visible = false
  const refocus = (): void => {
    if (visible) {
      target.setTimeout(() => {
        if (!menuHasFocus(target.document)) focusInput(target.document)
      }, 0)
    }
  }
  quiet(
    deps.listen(SHOWN, () => {
      visible = true
      target.dispatchEvent(new Event(CHATBAR_SHOWN_EVENT))
      focusInput(target.document)
      target.setTimeout(() => {
        if (!menuHasFocus(target.document)) focusInput(target.document)
      }, 60)
    }),
  )
  quiet(
    deps.listen(HIDDEN, () => {
      visible = false
    }),
  )
  target.addEventListener('blur', refocus)
  target.document.addEventListener('focusout', refocus)
}

/** The chat bar grows and shrinks with its content. */
function followContentHeight(deps: TauriDeps, target: Window): void {
  const root = target.document.getElementById('app')
  if (root === null || typeof ResizeObserver === 'undefined') return
  const report = (): void => {
    const height = Math.ceil(root.getBoundingClientRect().height) + CHATBAR_PADDING
    quiet(deps.invoke('set_chatbar_height', { height }))
  }
  new ResizeObserver(report).observe(root)
  report()
}

function showAlert(doc: Document, text: string): void {
  doc.querySelector('.shell-alert')?.remove()
  const note = doc.createElement('div')
  note.className = 'shell-alert'
  note.setAttribute('role', 'alert')
  note.textContent = text
  doc.body.prepend(note)
}

/** Home shows why the global shortcut is not working, instead of failing silently. */
function surfaceShortcutError(deps: TauriDeps, doc: Document): void {
  const show = (text: unknown): void => {
    if (typeof text === 'string' && text !== '') showAlert(doc, text)
  }
  deps.invoke<unknown>('shortcut_error').then(show, () => undefined)
  quiet(deps.listen(SHORTCUT_ERROR, show))
}

/**
 * When running inside the Tauri shell, set `window.__SIRUS__` (core address + hooks) and
 * wire per-window behaviour. In a plain browser this does nothing. Call before booting.
 */
export async function installTauriBridge(target: Window = window, deps?: TauriDeps): Promise<void> {
  if (!inTauri(target)) return
  const api = deps ?? (await loadDeps())
  const core = await readCore(api)
  target.__SIRUS__ = { ...target.__SIRUS__, ...buildBridge(api, core) }
  const body = target.document.body
  if (body.classList.contains('win-chatbar')) {
    keepChatbarFocused(api, target)
    followContentHeight(api, target)
  }
  if (body.classList.contains('win-home')) surfaceShortcutError(api, target.document)
}
