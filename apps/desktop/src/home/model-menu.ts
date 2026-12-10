import type { ModelSummary } from '@sirus/app-api'

export interface ModelGroup {
  readonly label: string | undefined
  readonly models: readonly ModelSummary[]
}

const TIER_ORDER = [
  ['small', 'Fast'],
  ['standard', 'Balanced'],
  ['large', 'Large'],
] as const

/** Groups by the profile tier. Without any profile there is nothing reliable to group by. */
export function groupModels(
  models: readonly ModelSummary[],
  inUse?: string,
): readonly ModelGroup[] {
  return groupByTier(orderModels(models, inUse))
}

/**
 * Pure: the model in use first, then the ones SIRUS loaded, then the rest, each group in its
 * given order. A general rule: no model is pinned by name or size.
 */
export function orderModels(
  models: readonly ModelSummary[],
  inUse?: string,
): readonly ModelSummary[] {
  const rank = (model: ModelSummary): number =>
    model.name === inUse ? 0 : model.loaded && model.ownedBySirus ? 1 : 2
  return models
    .map((model, index) => ({ model, index }))
    .sort((a, b) => rank(a.model) - rank(b.model) || a.index - b.index)
    .map(({ model }) => model)
}

function groupByTier(models: readonly ModelSummary[]): readonly ModelGroup[] {
  if (models.length === 0) return []
  if (models.every((m) => m.profile === undefined)) return [{ label: undefined, models }]
  const tiered = TIER_ORDER.map(([tier, label]) => ({
    label,
    models: models.filter((m) => m.profile?.tier === tier),
  }))
  const other = models.filter((m) => m.profile === undefined)
  const all: readonly ModelGroup[] = [...tiered, { label: 'Other', models: other }]
  return all.filter((g) => g.models.length > 0)
}

export interface Anchor {
  readonly left: number
  readonly top: number
  readonly bottom: number
  /** Top edge of a larger box the menu must clear (the whole composer); defaults to `top`. */
  readonly clearTop?: number
}
export interface Viewport {
  readonly width: number
  readonly height: number
}
export interface MenuPlacement {
  readonly up: boolean
  readonly maxHeight: number
  readonly width: number
  /** Horizontal offset from the anchor's left edge that keeps the menu inside the window. */
  readonly shiftX: number
  /** How far above the anchor's top the menu's bottom edge sits, before the gap. */
  readonly lift: number
}

const EDGE = 16
const GAP = 8
const MAX_HEIGHT = 420
const MIN_HEIGHT = 120
const MAX_WIDTH = 340

/** Pure: where roving focus goes for a key, clamped at the ends; undefined for other keys. */
export function nextIndex(key: string, current: number, count: number): number | undefined {
  if (key === 'ArrowDown') return Math.min(current + 1, count - 1)
  if (key === 'ArrowUp') return Math.max(current - 1, 0)
  if (key === 'Home') return 0
  if (key === 'End') return count - 1
  return undefined
}

/** Pure: picks the side with more room, caps the height, and clamps horizontally. */
export function placeMenu(anchor: Anchor, viewport: Viewport): MenuPlacement {
  const clearTop = anchor.clearTop ?? anchor.top
  const above = clearTop - EDGE - GAP
  const below = viewport.height - anchor.bottom - EDGE - GAP
  const up = above >= below
  const width = Math.min(MAX_WIDTH, viewport.width - 2 * EDGE)
  const maxLeft = viewport.width - EDGE - width
  const left = Math.max(EDGE, Math.min(anchor.left, maxLeft))
  return {
    up,
    maxHeight: Math.max(MIN_HEIGHT, Math.min(MAX_HEIGHT, up ? above : below)),
    width,
    shiftX: left - anchor.left,
    lift: Math.max(0, anchor.top - clearTop),
  }
}
