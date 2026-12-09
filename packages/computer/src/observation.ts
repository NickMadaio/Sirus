import type { AppRef } from './deny-list.js'
import type { Frame, HelperResult, OcrBox } from './helper-protocol.js'

export type ObservationSource = 'ax' | 'ocr' | 'screenshot' | 'grounding'

/** One thing SIRUS can see. `n` marks an actionable accessibility node; `box` an OCR box. */
export interface ObservedNode {
  readonly n?: number
  readonly box?: number
  readonly role: string
  readonly label: string
  readonly value?: string
  readonly frame: Frame
}

export interface Observation {
  readonly source: ObservationSource
  readonly app: AppRef
  readonly nodes: readonly ObservedNode[]
  readonly truncated: boolean
}

const MAX_TEXT = 80
const MAX_LINES = 150
const MIN_OCR_CONFIDENCE = 0.3

function clip(text: string, max = MAX_TEXT): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat
}

/** "AXTextField" becomes "textfield". */
export function shortRole(role: string): string {
  return role.replace(/^AX/, '').toLowerCase() || 'element'
}

export function observationFromSnapshot(
  app: AppRef,
  snapshot: HelperResult<'snapshot'>,
): Observation {
  const nodes = snapshot.nodes.map((node): ObservedNode => {
    const label = node.title ?? node.description ?? ''
    // Static text carries its content in `value`; show it as the label.
    const isText = node.n === undefined
    return {
      ...(node.n === undefined ? {} : { n: node.n }),
      role: node.role,
      label: isText ? (node.value ?? label) : label,
      ...(!isText && node.value !== undefined ? { value: node.value } : {}),
      frame: node.frame,
    }
  })
  return { source: 'ax', app, nodes, truncated: snapshot.truncated }
}

export function observationFromOcr(app: AppRef, boxes: readonly OcrBox[]): Observation {
  const kept = boxes.filter((box) => box.confidence >= MIN_OCR_CONFIDENCE && box.text.trim() !== '')
  const nodes = kept.map((box, index): ObservedNode => ({
    box: index + 1,
    role: 'OCRText',
    label: box.text,
    frame: box.frame,
  }))
  return { source: 'ocr', app, nodes, truncated: false }
}

export function actionableCount(observation: Observation): number {
  return observation.nodes.filter((node) => node.n !== undefined).length
}

/** The `[n]` or `(bN)` handle, or a plain indent for context text. */
function handle(node: ObservedNode): string {
  if (node.n !== undefined) return `[${String(node.n)}]`
  if (node.box !== undefined) return `(b${String(node.box)})`
  return '   '
}

export function renderNode(node: ObservedNode): string {
  const value = node.value === undefined ? '' : ` = "${clip(node.value)}"`
  return `${handle(node)} ${shortRole(node.role)} "${clip(node.label)}"${value}`
}

export function renderHeader(observation: Observation): string {
  const { app, source } = observation
  const title = app.windowTitle === undefined ? '' : ` - "${clip(app.windowTitle)}"`
  return `${app.name}${title} (${source})`
}

/** Compact text for a text-only model: actionable nodes numbered first, then context text. */
export function renderObservation(observation: Observation, maxLines = MAX_LINES): string {
  const numbered = observation.nodes.filter(
    (node) => node.n !== undefined || node.box !== undefined,
  )
  const context = observation.nodes.filter((node) => node.n === undefined && node.box === undefined)
  const lines = [...numbered, ...context].map(renderNode)
  const shown = lines.slice(0, maxLines)
  const hidden = lines.length - shown.length
  const notes = [
    ...(hidden > 0 ? [`... ${String(hidden)} more not shown`] : []),
    ...(observation.truncated ? ['(the tree was cut off; scroll or look again for more)'] : []),
  ]
  const body = shown.length === 0 ? ['(nothing visible)'] : shown
  return [renderHeader(observation), ...body, ...notes].join('\n')
}
