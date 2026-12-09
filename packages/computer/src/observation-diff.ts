import {
  renderHeader,
  renderNode,
  renderObservation,
  type Observation,
  type ObservedNode,
} from './observation.js'

export interface ChangedNode {
  readonly before: ObservedNode
  readonly after: ObservedNode
}

export interface ObservationDiff {
  readonly added: readonly ObservedNode[]
  readonly removed: readonly ObservedNode[]
  readonly changed: readonly ChangedNode[]
  readonly unchanged: number
}

/** Identity of a node across snapshots: role and label, plus a counter for repeats. */
function keyed(nodes: readonly ObservedNode[]): ReadonlyMap<string, ObservedNode> {
  const seen = new Map<string, number>()
  const entries = nodes.map((node): [string, ObservedNode] => {
    const base = `${node.role}|${node.label}`
    const count = seen.get(base) ?? 0
    seen.set(base, count + 1)
    return [`${base}#${String(count)}`, node]
  })
  return new Map(entries)
}

function sameNode(a: ObservedNode, b: ObservedNode): boolean {
  return a.n === b.n && a.box === b.box && a.value === b.value
}

/** What changed between two observations. Moved frames alone do not count as changes. */
export function diffObservations(previous: Observation, next: Observation): ObservationDiff {
  const before = keyed(previous.nodes)
  const after = keyed(next.nodes)
  const added = [...after].filter(([key]) => !before.has(key)).map(([, node]) => node)
  const removed = [...before].filter(([key]) => !after.has(key)).map(([, node]) => node)
  const both = [...after].filter(([key]) => before.has(key))
  const changed = both.flatMap(([key, node]): ChangedNode[] => {
    const old = before.get(key)
    return old === undefined || sameNode(old, node) ? [] : [{ before: old, after: node }]
  })
  return { added, removed, changed, unchanged: both.length - changed.length }
}

export function isEmptyDiff(diff: ObservationDiff): boolean {
  return diff.added.length + diff.removed.length + diff.changed.length === 0
}

export function renderDiff(diff: ObservationDiff, next: Observation): string {
  const head = `${renderHeader(next)}: ${String(diff.added.length)} added, ${String(diff.removed.length)} removed, ${String(diff.changed.length)} changed, ${String(diff.unchanged)} unchanged`
  if (isEmptyDiff(diff)) return `${head}\nNo change since the last look.`
  const lines = [
    ...diff.added.map((node) => `+ ${renderNode(node)}`),
    ...diff.removed.map((node) => `- ${renderNode(node)}`),
    ...diff.changed.map(
      ({ before, after }) => `~ ${renderNode(after)} (was ${renderNode(before).trim()})`,
    ),
  ]
  return [head, ...lines].join('\n')
}

function isSameWindow(a: Observation, b: Observation): boolean {
  return (
    a.source === b.source &&
    a.app.bundleId === b.app.bundleId &&
    a.app.windowTitle === b.app.windowTitle
  )
}

/** Windows or apps that differ, or mostly-new screens, are sent whole; otherwise only the diff. */
export function renderUpdate(previous: Observation | undefined, next: Observation): string {
  if (previous === undefined || !isSameWindow(previous, next)) return renderObservation(next)
  const diff = diffObservations(previous, next)
  const touched = diff.added.length + diff.removed.length + diff.changed.length
  const total = touched + diff.unchanged
  return total === 0 || touched / total > 0.6 ? renderObservation(next) : renderDiff(diff, next)
}
