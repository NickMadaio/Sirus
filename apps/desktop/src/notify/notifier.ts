import { effect, type ReadonlySignal } from '@preact/signals'
import type { SessionSummary, Settings } from '@sirus/app-api'
import {
  emptyMemory,
  isNotifyEnabled,
  planNotices,
  type Notice,
  type NotifyMemory,
} from './notify-rules.js'

export type PermissionState = 'granted' | 'denied' | 'prompt'

/** What the desktop shell offers for native notifications (absent in a plain browser). */
export interface NotifyHooks {
  readonly permission: () => Promise<PermissionState>
  readonly requestPermission: () => Promise<PermissionState>
  /** True when the home window has focus or the chat bar is up: the user is already looking. */
  readonly appFocused: () => Promise<boolean>
  readonly show: (notice: {
    readonly title: string
    readonly body: string
    readonly sessionId: string
  }) => Promise<void>
  /** Called with the chat id when the user clicks a notification. */
  readonly onOpenSession: (handler: (sessionId: string) => void) => void
}

/**
 * True when notifications may be shown. The system is asked only if it has not already answered,
 * so this is the single place a permission prompt can come from.
 */
export async function ensureNotifyPermission(hooks: NotifyHooks): Promise<boolean> {
  const state = await hooks.permission()
  if (state === 'granted') return true
  if (state === 'denied') return false
  return (await hooks.requestPermission()) === 'granted'
}

export interface NotifierOptions {
  readonly sessions: ReadonlySignal<readonly SessionSummary[]>
  readonly settings: ReadonlySignal<Settings | null>
  readonly hooks: NotifyHooks
  readonly openSession: (sessionId: string) => void
}

async function deliver(hooks: NotifyHooks, notice: Notice): Promise<void> {
  try {
    if (await hooks.appFocused()) return
    if (!(await ensureNotifyPermission(hooks))) return
    await hooks.show({ title: notice.title, body: notice.body, sessionId: notice.sessionId })
  } catch {
    // A notification that cannot be shown must never disturb the app.
  }
}

/** Watches the chat list and shows a native notification when a chat needs the user or ends. */
export function startNotifier(options: NotifierOptions): () => void {
  let memory: NotifyMemory = emptyMemory
  options.hooks.onOpenSession(options.openSession)
  return effect(() => {
    const plan = planNotices(memory, options.sessions.value)
    memory = plan.memory
    // Read without subscribing: a settings change alone must not re-run the plan.
    if (!isNotifyEnabled(options.settings.peek())) return
    for (const notice of plan.notices) void deliver(options.hooks, notice)
  })
}
