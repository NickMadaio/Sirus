import type { AxNode } from './cdp-schemas.js'

/** Most characters of snapshot text one call returns. */
export const MAX_SNAPSHOT_CHARS = 12_000
const MAX_TEXT_CHARS = 200
const MAX_VALUE_CHARS = 80
const MAX_INDENT = 8

const INTERACTIVE: ReadonlySet<string> = new Set([
  'link',
  'button',
  'textbox',
  'searchbox',
  'combobox',
  'checkbox',
  'radio',
  'menuitem',
  'menuitemcheckbox',
  'menuitemradio',
  'tab',
  'switch',
  'slider',
  'spinbutton',
  'option',
  'listbox',
  'treeitem',
])
const VALUE_ROLES: ReadonlySet<string> = new Set([
  'textbox',
  'searchbox',
  'combobox',
  'slider',
  'spinbutton',
])
const STATES = ['disabled', 'checked', 'expanded', 'selected', 'required'] as const

/** Which element each short name (e12) stands for. Names stay the same while the element exists. */
export interface RefTable {
  readonly byRef: ReadonlyMap<string, number>
  readonly byBackend: ReadonlyMap<number, string>
  readonly next: number
}

export const EMPTY_REFS: RefTable = { byRef: new Map(), byBackend: new Map(), next: 1 }

const text = (value: unknown): string => (typeof value === 'string' ? value : '')
const collapse = (value: string): string => value.replace(/\s+/g, ' ').trim()
const clip = (value: string, max: number): string =>
  value.length > max ? `${value.slice(0, max - 1)}…` : value

function stateOf(node: AxNode): string {
  const parts = STATES.flatMap((name) => {
    const found = node.properties?.find((p) => p.name === name)?.value.value
    if (found === true) return [name]
    if (typeof found === 'string' || typeof found === 'number') return [`${name}=${String(found)}`]
    return []
  })
  return parts.length === 0 ? '' : ` (${parts.join(', ')})`
}

function levelOf(node: AxNode): string {
  const level = node.properties?.find((p) => p.name === 'level')?.value.value
  return typeof level === 'number' ? ` (h${String(level)})` : ''
}

interface Walk {
  lines: string[]
  byRef: Map<string, number>
  byBackend: Map<number, string>
  next: number
}

function refFor(walk: Walk, node: AxNode): string | undefined {
  if (node.backendDOMNodeId === undefined) return undefined
  const known = walk.byBackend.get(node.backendDOMNodeId)
  if (known !== undefined) {
    walk.byRef.set(known, node.backendDOMNodeId)
    return known
  }
  const ref = `e${String(walk.next)}`
  walk.next += 1
  walk.byBackend.set(node.backendDOMNodeId, ref)
  walk.byRef.set(ref, node.backendDOMNodeId)
  return ref
}

function describeNode(walk: Walk, node: AxNode, role: string, name: string): string | undefined {
  if (INTERACTIVE.has(role)) {
    const ref = refFor(walk, node)
    const value = VALUE_ROLES.has(role) ? collapse(text(node.value?.value)) : ''
    const shown = value === '' ? '' : ` value="${clip(value, MAX_VALUE_CHARS)}"`
    const label = name === '' ? '' : ` "${clip(name, MAX_TEXT_CHARS)}"`
    return `${ref === undefined ? '' : `[${ref}] `}${role}${label}${shown}${stateOf(node)}`
  }
  if (role === 'heading' && name !== '')
    return `heading "${clip(name, MAX_TEXT_CHARS)}"${levelOf(node)}`
  if (role === 'image' && name !== '') return `image "${clip(name, MAX_TEXT_CHARS)}"`
  return undefined
}

function visit(
  walk: Walk,
  index: ReadonlyMap<string, AxNode>,
  node: AxNode,
  depth: number,
  suppressText: boolean,
): void {
  const role = text(node.role?.value)
  const name = collapse(text(node.name?.value))
  let line: string | undefined
  let childSuppress = suppressText
  if (node.ignored !== true) {
    line = describeNode(walk, node, role, name)
    if (line === undefined && role === 'StaticText' && !suppressText && name !== '') {
      line = clip(name, MAX_TEXT_CHARS)
    }
    if (line !== undefined && role !== 'StaticText' && name !== '') childSuppress = true
  }
  if (line !== undefined && walk.lines.at(-1)?.trim() !== line) {
    walk.lines.push(`${'  '.repeat(Math.min(depth, MAX_INDENT))}${line}`)
  }
  const nextDepth = line === undefined ? depth : depth + 1
  for (const id of node.childIds ?? []) {
    const child = index.get(id)
    if (child !== undefined) visit(walk, index, child, nextDepth, childSuppress)
  }
}

export interface BuiltSnapshot {
  readonly lines: readonly string[]
  readonly refs: RefTable
}

/** The page's accessibility tree as short indented lines, with a stable name (e12) on everything you can act on. */
export function buildSnapshot(nodes: readonly AxNode[], previous: RefTable): BuiltSnapshot {
  const index = new Map(nodes.map((node) => [node.nodeId, node]))
  const walk: Walk = {
    lines: [],
    byRef: new Map(),
    byBackend: new Map(previous.byBackend),
    next: previous.next,
  }
  const roots = nodes.filter((node) => node.parentId === undefined || !index.has(node.parentId))
  for (const root of roots) visit(walk, index, root, 0, false)
  return {
    lines: walk.lines,
    refs: { byRef: walk.byRef, byBackend: walk.byBackend, next: walk.next },
  }
}

export interface RenderInput {
  readonly url: string
  readonly title: string
  readonly lines: readonly string[]
  /** The lines of the last snapshot of this same page, when there was one. */
  readonly previous?: readonly string[] | undefined
  readonly maxChars?: number | undefined
}

function fit(lines: readonly string[], budget: number, hint: string): string {
  const kept: string[] = []
  let used = 0
  for (const line of lines) {
    used += line.length + 1
    if (used > budget) break
    kept.push(line)
  }
  const left = lines.length - kept.length
  const more = left > 0 ? [`[${String(left)} more lines not shown. ${hint}]`] : []
  return [...kept, ...more].join('\n')
}

/**
 * The text the model reads. With an earlier snapshot of the same page and a small change, only
 * what changed is shown (`+` new, `-` gone); otherwise the whole page, cut to fit.
 */
export function renderSnapshot(input: RenderInput): string {
  const budget = input.maxChars ?? MAX_SNAPSHOT_CHARS
  const header = `Page: ${input.title === '' ? '(untitled)' : input.title}\nURL: ${input.url}`
  const { lines, previous } = input
  if (previous !== undefined) {
    const before = new Set(previous)
    const now = new Set(lines)
    const added = lines.filter((line) => !before.has(line))
    const gone = previous.filter((line) => !now.has(line))
    if (added.length + gone.length === 0) {
      return `${header}\nNo changes since the last snapshot.`
    }
    if ((added.length + gone.length) * 2 <= lines.length) {
      const changes = [...added.map((l) => `+ ${l}`), ...gone.map((l) => `- ${l}`)]
      const body = fit(changes, budget, 'Take a fresh snapshot after navigating')
      return `${header}\nChanges since the last snapshot (+ new, - gone):\n${body}`
    }
  }
  if (lines.length === 0) return `${header}\nThe page has nothing to show yet.`
  return `${header}\n${fit(lines, budget, 'Use browser_read for the full text')}`
}
