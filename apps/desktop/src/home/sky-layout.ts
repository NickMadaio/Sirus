/** The sky map's geometry. Pure: ids and recency in, positions out; no clock, no randomness. */

export type StarState = 'idle' | 'running' | 'needs' | 'error'

export interface SkyProject {
  readonly id: string
  readonly name: string
  /** When the project's newest chat was touched (ms); 0 for none. Bigger is newer. */
  readonly recency: number
  readonly state: StarState
}

export interface SkyStar {
  readonly id: string
  readonly name: string
  readonly x: number
  readonly y: number
  /** Spike span in map units: the newest star is the biggest. */
  readonly spike: number
  /** Radius of the star's bright core. */
  readonly core: number
  readonly state: StarState
  /** The name as drawn (long names are cut). */
  readonly label: string
  /** The label sits left of the star, so it never leaves the map. */
  readonly labelLeft: boolean
}

export interface SkyLayout {
  readonly stars: readonly SkyStar[]
  /** Pairs of star ids, in recency order: the constellation. */
  readonly edges: readonly (readonly [string, string])[]
  /** Projects past the cap that are not drawn. */
  readonly more: number
  /** Those projects, newest first, so they can still be opened. */
  readonly rest: readonly SkyProject[]
}

export const SKY_WIDTH = 760
export const SKY_HEIGHT = 182
export const MAX_STARS = 12
export const MAX_EDGE_STARS = 5

const MARGIN_X = 48
const MARGIN_TOP = 28
const MARGIN_BOTTOM = 30
const HASH_ATTEMPTS = 64
const SCAN_STEP = 8
const TOTAL_ATTEMPTS = HASH_ATTEMPTS + 1400
const LABEL_CHAR = 7.8
const LABEL_OFFSET = 14
const LABEL_HEIGHT = 14
const BOX_PAD = 4
const MAX_LABEL = 18
const NEEDS_TEXT = ' · needs you'
const MAX_SPIKE = 24
const MIN_SPIKE = 9

const STATE_WEIGHT: Readonly<Record<StarState, number>> = {
  needs: 3,
  running: 2,
  error: 1,
  idle: 0,
}

/** A stable 32-bit FNV-1a hash of an id. */
export function hashId(id: string): number {
  let hash = 0x811c9dc5
  for (let i = 0; i < id.length; i += 1) {
    hash = Math.imul(hash ^ id.charCodeAt(i), 0x01000193)
  }
  return hash >>> 0
}

/** Mix a hash with a salt into a number in [0, 1). */
function unit(hash: number, salt: number): number {
  let h = Math.imul(hash ^ Math.imul(salt + 1, 0x9e3779b1), 0x85ebca6b)
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35)
  return ((h ^ (h >>> 16)) >>> 0) / 0x1_0000_0000
}

interface Point {
  readonly x: number
  readonly y: number
}

const clamp = (value: number, low: number, high: number): number =>
  Math.min(high, Math.max(low, value))

/** The nth place to try for a star: hashed first, then a spiral out from the first one. */
function candidate(hash: number, attempt: number): Point {
  const spanX = SKY_WIDTH - 2 * MARGIN_X
  const spanY = SKY_HEIGHT - MARGIN_TOP - MARGIN_BOTTOM
  const home = { x: MARGIN_X + unit(hash, 0) * spanX, y: MARGIN_TOP + unit(hash, 1) * spanY }
  if (attempt === 0) return home
  if (attempt < HASH_ATTEMPTS) {
    return {
      x: MARGIN_X + unit(hash, 2 * attempt) * spanX,
      y: MARGIN_TOP + unit(hash, 2 * attempt + 1) * spanY,
    }
  }
  // Hashed tries failed: sweep the whole map on a grid, starting somewhere the id picks.
  const cols = Math.floor(spanX / SCAN_STEP) + 1
  const rows = Math.floor(spanY / SCAN_STEP) + 1
  const index = (attempt - HASH_ATTEMPTS + Math.floor(unit(hash, 99) * cols * rows)) % (cols * rows)
  return {
    x: MARGIN_X + (index % cols) * SCAN_STEP,
    y: MARGIN_TOP + Math.floor(index / cols) * SCAN_STEP,
  }
}

interface Rect {
  readonly left: number
  readonly top: number
  readonly right: number
  readonly bottom: number
}

/** The name as drawn: long names are cut so a label stays a known width. */
export function labelOf(name: string): string {
  return name.length > MAX_LABEL ? `${name.slice(0, MAX_LABEL - 1)}…` : name
}

/** The room a star takes: its spikes and its label (with the "needs you" tag when waiting). */
export function boxOf(
  spot: Point,
  spike: number,
  label: string,
  state: StarState,
  labelLeft: boolean,
): Rect {
  const chars = label.length + (state === 'needs' ? NEEDS_TEXT.length : 0)
  const width = LABEL_OFFSET + chars * LABEL_CHAR
  const half = Math.max(spike, LABEL_HEIGHT) / 2
  return {
    left: labelLeft ? spot.x - width : spot.x - spike / 2,
    right: labelLeft ? spot.x + spike / 2 : spot.x + width,
    top: spot.y - half,
    bottom: spot.y + half,
  }
}

const overlap = (a: Rect, b: Rect): number =>
  Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left) + BOX_PAD) *
  Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) + BOX_PAD)

const outside = (r: Rect): number =>
  Math.max(0, -r.left) +
  Math.max(0, r.right - SKY_WIDTH) +
  Math.max(0, -r.top) +
  Math.max(0, r.bottom - SKY_HEIGHT)

interface Placement {
  readonly spot: Point
  readonly labelLeft: boolean
  readonly rect: Rect
}

/** Prefer the label on the right; use the left when the right would leave the map. */
function fit(spot: Point, spike: number, label: string, state: StarState): Placement {
  const right = boxOf(spot, spike, label, state, false)
  if (outside(right) === 0) return { spot, labelLeft: false, rect: right }
  const left = boxOf(spot, spike, label, state, true)
  return outside(left) < outside(right)
    ? { spot, labelLeft: true, rect: left }
    : { spot, labelLeft: false, rect: right }
}

/** The first spot whose star and label touch no one, or the least crowded one tried. */
function place(
  hash: number,
  placed: readonly Rect[],
  spike: number,
  label: string,
  state: StarState,
): Placement {
  let best: Placement | null = null
  let bestCost = Infinity
  for (let attempt = 0; attempt < TOTAL_ATTEMPTS && bestCost > 0; attempt += 1) {
    const choice = fit(candidate(hash, attempt), spike, label, state)
    const cost =
      placed.reduce((sum, other) => sum + overlap(choice.rect, other), 0) +
      outside(choice.rect) * 50
    if (cost < bestCost) {
      best = choice
      bestCost = cost
    }
  }
  return best ?? fit(candidate(hash, 0), spike, label, state)
}

const newestFirst = (a: SkyProject, b: SkyProject): number =>
  b.recency - a.recency || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

/** The brightest 12: waiting stars, then running, then failing, then the newest. */
function brightest(projects: readonly SkyProject[]): readonly SkyProject[] {
  return [...projects]
    .sort((a, b) => STATE_WEIGHT[b.state] - STATE_WEIGHT[a.state] || newestFirst(a, b))
    .slice(0, MAX_STARS)
}

function spikeFor(rank: number, count: number): number {
  if (count <= 1) return MAX_SPIKE
  return MAX_SPIKE - ((MAX_SPIKE - MIN_SPIKE) * rank) / (count - 1)
}

/**
 * Lay the projects out as stars. A star's place comes from its id alone, so adding a project
 * never moves the others (unless they would touch, and then only the later one in hash order).
 */
export function layoutSky(
  projects: readonly SkyProject[],
  hash: (id: string) => number = hashId,
): SkyLayout {
  const shown = brightest(projects)
  const byRecency = [...shown].sort(newestFirst)
  const rankOf = new Map(byRecency.map((p, rank) => [p.id, rank] as const))
  const placed: Rect[] = []
  const spots = new Map<string, Placement>()
  const order = [...shown].sort((a, b) => hash(a.id) - hash(b.id) || (a.id < b.id ? -1 : 1))
  for (const item of order) {
    const spike = spikeFor(rankOf.get(item.id) ?? 0, byRecency.length)
    const spot = place(hash(item.id), placed, spike, labelOf(item.name), item.state)
    placed.push(spot.rect)
    spots.set(item.id, spot)
  }
  const stars = byRecency.map((item, rank): SkyStar => {
    const at = spots.get(item.id)
    const spike = spikeFor(rank, byRecency.length)
    return {
      id: item.id,
      name: item.name,
      x: Math.round(at?.spot.x ?? 0),
      y: Math.round(at?.spot.y ?? 0),
      spike,
      core: Math.round(spike * 0.23 * 10) / 10,
      state: item.state,
      label: labelOf(item.name),
      labelLeft: at?.labelLeft ?? false,
    }
  })
  const lead = byRecency.slice(0, MAX_EDGE_STARS)
  const edges = lead.slice(1).map((star, i) => [lead[i]?.id ?? '', star.id] as const)
  const shownIds = new Set(shown.map((p) => p.id))
  const rest = projects.filter((p) => !shownIds.has(p.id)).sort(newestFirst)
  return { stars, edges, more: rest.length, rest }
}

/** The id one step left (-1) or right (1) of a star, or the first or last; the ends stay put. */
export function neighbour(
  stars: readonly SkyStar[],
  from: string,
  step: 1 | -1 | 'first' | 'last',
): string | null {
  const ordered = [...stars].sort((a, b) => a.x - b.x || a.y - b.y)
  if (step === 'first') return ordered[0]?.id ?? null
  if (step === 'last') return ordered[ordered.length - 1]?.id ?? null
  const at = ordered.findIndex((star) => star.id === from)
  if (at === -1) return ordered[0]?.id ?? null
  return ordered[clamp(at + step, 0, ordered.length - 1)]?.id ?? null
}
