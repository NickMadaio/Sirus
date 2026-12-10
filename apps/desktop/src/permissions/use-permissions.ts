import type { ComputerPermissions } from '@sirus/app-api'
import { useCallback, useEffect, useRef, useState } from 'preact/hooks'
import { useRefreshOnFocus } from '../home/use-refresh-on-focus.js'
import { bridge } from '../ui/bridge.js'
import type { PermissionFacts, PermissionId, PermissionRow } from './permission-model.js'
import type { PermissionsApi } from './types.js'

/** How often the open page looks again, so a switch turned on in System Settings shows soon. */
export const PERMISSIONS_POLL_MS = 3000

type NotifyState = 'granted' | 'denied' | 'prompt'

export interface PermissionsControl {
  /** The permissions to list: the notification row only where the app can notify. */
  readonly rows: readonly PermissionRow[]
  readonly factsFor: (id: PermissionId) => PermissionFacts
  readonly busy: PermissionId | 'reset' | null
  readonly problem: string | null
  readonly grant: (id: PermissionId) => void
  readonly reset: () => void
  readonly openSettings: (row: PermissionRow) => void
  /** Whether this app can open System Settings at all. */
  readonly canOpen: boolean
}

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : 'Something went wrong.'

/**
 * Keeps the permission rows true: looks on mount, when the window regains focus and every few
 * seconds while open, and never prompts. Only `grant` can raise a macOS dialog.
 */
export function usePermissions(
  api: PermissionsApi,
  allRows: readonly PermissionRow[],
): PermissionsControl {
  const notify = bridge().notify
  const [report, setReport] = useState<ComputerPermissions | null>(null)
  const [notifyState, setNotifyState] = useState<NotifyState | null>(null)
  const [opened, setOpened] = useState<readonly PermissionId[]>([])
  const [returned, setReturned] = useState<readonly PermissionId[]>([])
  const [busy, setBusy] = useState<PermissionId | 'reset' | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const latest = useRef({ api, notify, opened })
  latest.current = { api, notify, opened }

  const looking = useRef(false)
  const refresh = useCallback((): void => {
    // Focus, visibility and the timer can fire together; one look at a time is enough.
    if (looking.current) return
    looking.current = true
    const { api: current, notify: hooks } = latest.current
    current
      .check()
      .then(setReport, (error: unknown) => {
        setReport({ status: 'unavailable', reason: messageOf(error) })
      })
      .finally(() => {
        looking.current = false
      })
    hooks?.permission().then(setNotifyState, () => undefined)
  }, [])
  useEffect(refresh, [refresh])
  useRefreshOnFocus(refresh, true, PERMISSIONS_POLL_MS)
  // Coming back to SIRUS after System Settings was opened is what "needs restart" is judged on.
  useEffect(() => {
    const back = (): void => {
      setReturned(latest.current.opened)
    }
    window.addEventListener('focus', back)
    return () => {
      window.removeEventListener('focus', back)
    }
  }, [])

  const remember = (id: PermissionId): void => {
    setOpened((list) => (list.includes(id) ? list : [...list, id]))
  }
  const grant = (id: PermissionId): void => {
    setProblem(null)
    setBusy(id)
    remember(id)
    const done = (): void => {
      setBusy(null)
    }
    const fail = (error: unknown): void => {
      setProblem(messageOf(error))
      done()
    }
    if (id === 'notifications') {
      latest.current.notify?.requestPermission().then((state) => {
        setNotifyState(state)
        done()
      }, fail)
      return
    }
    api.request(id).then((next) => {
      setReport(next)
      done()
    }, fail)
  }
  const reset = (): void => {
    setProblem(null)
    setBusy('reset')
    api.reset().then(
      (next) => {
        setReport(next)
        setReturned([])
        setBusy(null)
      },
      (error: unknown) => {
        setProblem(messageOf(error))
        setBusy(null)
      },
    )
  }
  const open = bridge().openPrivacySettings
  const openSettings = (row: PermissionRow): void => {
    remember(row.id)
    setProblem(null)
    open?.(row.pane).catch((error: unknown) => {
      setProblem(messageOf(error))
    })
  }
  const factsFor = (id: PermissionId): PermissionFacts => {
    const back = returned.includes(id)
    if (id === 'notifications') {
      return {
        granted: notifyState === null ? undefined : notifyState === 'granted',
        denied: notifyState === 'denied',
        returnedFromSettings: back,
      }
    }
    if (report === null) return { granted: undefined }
    if (report.status === 'unavailable') return { granted: undefined, reason: report.reason }
    return {
      granted: id === 'accessibility' ? report.accessibility : report.screenRecording,
      returnedFromSettings: back,
    }
  }
  const rows = allRows.filter((row) => row.id !== 'notifications' || notify !== undefined)
  return { rows, factsFor, busy, problem, grant, reset, openSettings, canOpen: open !== undefined }
}
