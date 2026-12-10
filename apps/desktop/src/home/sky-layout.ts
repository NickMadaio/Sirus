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
  /** The label sits left of the star, so it never leaves the map. */
  readonly labelLeft: boolean
}

export interface SkyLayout {
  readonly stars: readonly SkyStar[]
  /** Pairs of star ids, in recency order: the constellation. */
  readonly edges: readonly (readonly [string, string])[]
  /** Projects past the cap that are not drawn. */
  readonly more: number
}

export const SKY_WIDTH = 760
export const SKY_HEIGHT = 182
export const MAX_STARS = 12
export const MAX_EDGE_STARS = 5

const MARGIN_X = 48
const MARGIN_TOP = 28
const MARGIN_BOTTOM = 40
const MIN_GAP = 56
const HASH_ATTEMPTS = 16
const TOTAL_ATTEMPTS = 40
const SPIRAL_STEP = 14
const GOLDEN_ANGLE = 2.399963
const MAX_SPIKE = 24
const MIN_SPIKE = 9
const LABEL_LEFT_FROM = 0.7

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

function inside(point: Point): Point {
  return {
    x: clamp(point.x, MARGIN_X, SKY_WIDTH - MARGIN_X),
    y: clamp(point.y, MARGIN_TOP, SKY_HEIGHT - MARGIN_BOTTOM),
  }
}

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
  const turn = attempt - HASH_ATTEMPTS + 1
  const radius = SPIRAL_STEP * turn
  return inside({
    x: home.x + Math.cos(turn * GOLDEN_ANGLE) * radius,
    y: home.y + Math.sin(turn * GOLDEN_ANGLE) * radius * 0.6,
  })
}

const nearest = (point: Point, placed: readonly Point[]): number =>
  placed.reduce(
    (least, other) => Math.min(least, Math.hypot(point.x - other.x, point.y - other.y)),
    Infinity,
  )

/** The first spot that clears every placed star, or the roomiest one tried. */
function place(hash: number, placed: readonly Point[]): Point {
  let best = candidate(hash, 0)
  let bestRoom = nearest(best, placed)
  for (let attempt = 0; attempt < TOTAL_ATTEMPTS && bestRoom < MIN_GAP; attempt += 1) {
    const spot = candidate(hash, attempt)
    const room = nearest(spot, placed)
    if (room > bestRoom) {
      best = spot
      bestRoom = room
    }
  }
  return best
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
  const placed: Point[] = []
  const spots = new Map<string, Point>()
  const order = [...shown].sort((a, b) => hash(a.id) - hash(b.id) || (a.id < b.id ? -1 : 1))
  for (const item of order) {
    const spot = place(hash(item.id), placed)
    placed.push(spot)
    spots.set(item.id, spot)
  }
  const stars = byRecency.map((item, rank): SkyStar => {
    const spot = spots.get(item.id) ?? { x: 0, y: 0 }
    const spike = spikeFor(rankOf.get(item.id) ?? rank, byRecency.length)
    return {
      id: item.id,
      name: item.name,
      x: Math.round(spot.x),
      y: Math.round(spot.y),
      spike,
      core: Math.round(spike * 0.23 * 10) / 10,
      state: item.state,
      labelLeft: spot.x > SKY_WIDTH * LABEL_LEFT_FROM,
    }
  })
  const lead = byRecency.slice(0, MAX_EDGE_STARS)
  const edges = lead.slice(1).map((star, i) => [lead[i]?.id ?? '', star.id] as const)
  return { stars, edges, more: projects.length - shown.length }
}

/** The id one step left (-1) or right (1) of a star, in visual order; the ends stay put. */
export function neighbour(stars: readonly SkyStar[], from: string, step: 1 | -1): string | null {
  const ordered = [...stars].sort((a, b) => a.x - b.x || a.y - b.y)
  if (ordered.length === 0) return null
  const at = ordered.findIndex((star) => star.id === from)
  if (at === -1) return ordered[0]?.id ?? null
  return ordered[clamp(at + step, 0, ordered.length - 1)]?.id ?? null
}
