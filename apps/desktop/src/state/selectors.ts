import type { PlanStep } from '@sirus/contracts'
import type { SessionState } from '@sirus/app-api'
import type { NoteView, TurnView } from './turn-view.js'

export interface PlanProgress {
  readonly total: number
  readonly done: number
  /** 1-based number of the step being worked on (or the next one). */
  readonly current: number
  readonly currentTitle: string
  readonly finished: boolean
}

const FINISHED: ReadonlySet<PlanStep['status']> = new Set(['done', 'failed', 'skipped'])

export function planProgress(view: TurnView): PlanProgress | null {
  if (view.plan === null) return null
  const steps = view.plan.steps
  const done = steps.filter((step) => FINISHED.has(step.status)).length
  const running = steps.findIndex((step) => step.status === 'running')
  const next = running === -1 ? steps.findIndex((step) => !FINISHED.has(step.status)) : running
  const finished = next === -1
  const index = finished ? steps.length - 1 : next
  return {
    total: steps.length,
    done,
    current: index + 1,
    currentTitle: steps[index]?.title ?? '',
    finished,
  }
}

/** The newest progress lines, oldest of them first. */
export function latestNotes(view: TurnView, count: number): readonly string[] {
  const notes = view.timeline.filter((item): item is NoteView => item.kind === 'note')
  return notes.slice(-count).map((note) => note.text)
}

export type Chip = 'working' | 'needs-you' | 'done' | 'failed' | 'stopped' | null

/** The sidebar chip for a session state. */
export function chipFor(state: SessionState): Chip {
  switch (state) {
    case 'working':
    case 'paused':
      return 'working'
    case 'waiting_input':
    case 'waiting_approval':
      return 'needs-you'
    case 'done':
      return 'done'
    case 'failed':
      return 'failed'
    case 'cancelled':
      return 'stopped'
    case 'idle':
      return null
  }
}

export const CHIP_LABEL: Readonly<Record<Exclude<Chip, null>, string>> = {
  working: 'working',
  'needs-you': 'needs you',
  done: 'done',
  failed: 'failed',
  stopped: 'stopped',
}

export function needsYou(state: SessionState): boolean {
  return chipFor(state) === 'needs-you'
}

/** A turn is in flight: the core refuses to delete such a chat until it is stopped. */
export function sessionRunning(state: SessionState): boolean {
  return state === 'working' || state === 'paused' || needsYou(state)
}

export function formatDuration(ms: number): string {
  if (ms < 1000) return `${String(Math.round(ms))} ms`
  const seconds = ms / 1000
  if (seconds < 60) return `${seconds < 10 ? seconds.toFixed(1) : String(Math.round(seconds))} s`
  const minutes = Math.floor(seconds / 60)
  return `${String(minutes)} m ${String(Math.round(seconds % 60))} s`
}

export function formatTokens(count: number): string {
  return count >= 1000 ? `${(count / 1000).toFixed(1)}k` : String(count)
}

export function formatBytes(bytes: number): string {
  const gb = bytes / 1024 ** 3
  return gb >= 1 ? `${gb.toFixed(1)} GB` : `${String(Math.round(bytes / 1024 ** 2))} MB`
}

export function formatContext(tokens: number): string {
  return tokens >= 1024 ? `${String(Math.round(tokens / 1024))}k ctx` : `${String(tokens)} ctx`
}

/** "just now", "5 m", "3 h", or the date: for the sidebar. */
export function relativeTime(iso: string, now: number): string {
  const minutes = Math.floor((now - Date.parse(iso)) / 60_000)
  if (!Number.isFinite(minutes) || minutes < 1) return 'now'
  if (minutes < 60) return `${String(minutes)} m`
  if (minutes < 1440) return `${String(Math.floor(minutes / 60))} h`
  return `${String(Math.floor(minutes / 1440))} d`
}
