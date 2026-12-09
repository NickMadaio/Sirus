import type { Plan } from '@sirus/contracts'
import type { TimelineItem, ToolStatus } from '../state/turn-view.js'

export type ProgressStatus = 'pending' | 'running' | 'done' | 'failed' | 'skipped'

/** All a progress line needs. Richer events map onto this later without touching the view. */
export interface ProgressItem {
  readonly label: string
  readonly status: ProgressStatus
}

const TOOL_STATUS: Readonly<Record<ToolStatus, ProgressStatus>> = {
  running: 'running',
  ok: 'done',
  error: 'failed',
  denied: 'failed',
  cancelled: 'skipped',
}

export function toolItems(timeline: readonly TimelineItem[]): readonly ProgressItem[] {
  return timeline.flatMap((item) =>
    item.kind === 'tool' ? [{ label: item.label, status: TOOL_STATUS[item.status] }] : [],
  )
}

export function planItems(plan: Plan | null): readonly ProgressItem[] {
  if (plan === null) return []
  return plan.steps.map((step) => ({ label: step.title, status: step.status }))
}

export interface Trimmed {
  readonly shown: readonly ProgressItem[]
  readonly hidden: number
}

/** The newest `limit` items, and how many older ones were folded away. */
export function trimItems(items: readonly ProgressItem[], limit: number): Trimmed {
  const keep = Math.max(0, limit)
  const start = Math.max(0, items.length - keep)
  return { shown: items.slice(start), hidden: start }
}
