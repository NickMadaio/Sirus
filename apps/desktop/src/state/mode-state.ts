import { signal, type Signal } from '@preact/signals'
import type { AppClient, SessionSummary, Settings, StartTurnBody } from '@sirus/app-api'
import type { PermissionMode } from '@sirus/contracts'
import { effectiveMode, modeAfterPlan } from '../home/permission-modes.js'

/** What the permission mode of a chat needs from the store. */
export interface ModeDeps {
  readonly client: Pick<AppClient, 'patchSession'>
  readonly selectedId: Signal<string | null>
  readonly sessions: Signal<readonly SessionSummary[]>
  readonly settings: Signal<Settings | null>
  /** Put a session the core answered with into the list. */
  readonly put: (session: SessionSummary) => void
  readonly guard: (work: () => Promise<void>) => Promise<void>
  readonly send: (sessionId: string, body: StartTurnBody) => Promise<boolean>
}

/** The words that start the work after a plan. */
export const START_PLAN_TEXT = 'Go ahead with the plan.'

const DRAFT = ''

export interface ModeState {
  /** The mode picked for a chat that is not created yet; null for the default. */
  readonly draftMode: Signal<PermissionMode | null>
  /** The mode of the open chat (or the draft), as the composer shows it. */
  current(): PermissionMode
  /** Change the open chat's mode, or the draft's. */
  setMode(mode: PermissionMode): Promise<void>
  /** A chat was just created: give it the mode picked in the draft. */
  adoptDraft(session: SessionSummary): Promise<SessionSummary>
  /** The draft is gone (a different chat or a new draft): forget what was picked. */
  resetDraft(): void
  /** Leave plan mode for the mode it came from, and tell SIRUS to go ahead. */
  startPlan(sessionId: string): Promise<boolean>
}

export function createModeState(deps: ModeDeps): ModeState {
  const draftMode = signal<PermissionMode | null>(null)
  /** Where each chat was before it went to plan mode ('' is the draft). */
  let before: ReadonlyMap<string, PermissionMode> = new Map()
  const defaultMode = (): PermissionMode | undefined =>
    deps.settings.value?.permissions?.defaultMode

  const modeOf = (id: string | null): PermissionMode => {
    const own =
      id === null
        ? (draftMode.value ?? undefined)
        : deps.sessions.value.find((session) => session.id === id)?.mode
    return effectiveMode(own, defaultMode())
  }

  /** The chat is about to enter plan mode: note what it was in, unless it was already planning. */
  const remember = (key: string): void => {
    const now = modeOf(key === DRAFT ? null : key)
    if (now !== 'plan') before = new Map(before).set(key, now)
  }

  const change = async (id: string, mode: PermissionMode): Promise<void> => {
    deps.put(await deps.client.patchSession(id, { mode }))
  }

  return {
    draftMode,
    current: () => modeOf(deps.selectedId.value),
    setMode: (mode) =>
      deps.guard(async () => {
        const id = deps.selectedId.value
        if (mode === 'plan') remember(id ?? DRAFT)
        if (id === null) {
          draftMode.value = mode
          return
        }
        await change(id, mode)
      }),
    adoptDraft: async (session) => {
      const picked = draftMode.value
      if (picked === null) return session
      const earlier = before.get(DRAFT)
      if (earlier !== undefined) before = new Map(before).set(session.id, earlier)
      before = new Map([...before].filter(([key]) => key !== DRAFT))
      const saved = await deps.client.patchSession(session.id, { mode: picked })
      deps.put(saved)
      draftMode.value = null
      return saved
    },
    resetDraft: () => {
      draftMode.value = null
      before = new Map([...before].filter(([key]) => key !== DRAFT))
    },
    startPlan: async (sessionId) => {
      const target = modeAfterPlan(before.get(sessionId), defaultMode())
      let sent = false
      await deps.guard(async () => {
        await change(sessionId, target)
        sent = await deps.send(sessionId, { text: START_PLAN_TEXT })
      })
      return sent
    },
  }
}
