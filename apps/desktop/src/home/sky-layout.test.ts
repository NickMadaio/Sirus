import { describe, expect, it } from 'vitest'
import {
  MAX_STARS,
  MAX_EDGE_STARS,
  SKY_HEIGHT,
  SKY_WIDTH,
  boxOf,
  hashId,
  labelOf,
  layoutSky,
  neighbour,
  type SkyProject,
} from './sky-layout.js'

const project = (id: string, recency = 0, state: SkyProject['state'] = 'idle'): SkyProject => ({
  id,
  name: `Name ${id}`,
  recency,
  state,
})

const many = (count: number): SkyProject[] =>
  Array.from({ length: count }, (_, i) => project(`p_${String(i)}`, 1000 - i))

const dist = (a: { x: number; y: number }, b: { x: number; y: number }): number =>
  Math.hypot(a.x - b.x, a.y - b.y)

describe('hashId', () => {
  it('is stable and spreads different ids', () => {
    expect(hashId('abc')).toBe(hashId('abc'))
    expect(hashId('abc')).not.toBe(hashId('abd'))
    expect(hashId('abc')).toBeGreaterThanOrEqual(0)
  })
})

describe('layoutSky', () => {
  it('is empty without projects', () => {
    expect(layoutSky([])).toEqual({ stars: [], edges: [], more: 0, rest: [] })
  })

  it('places every star inside the map, with room for its label', () => {
    for (const star of layoutSky(many(12)).stars) {
      expect(star.x).toBeGreaterThanOrEqual(0)
      expect(star.x).toBeLessThanOrEqual(SKY_WIDTH)
      expect(star.y).toBeGreaterThanOrEqual(0)
      expect(star.y).toBeLessThanOrEqual(SKY_HEIGHT)
    }
  })

  it('is deterministic and independent of input order', () => {
    const list = many(8)
    const a = layoutSky(list)
    const b = layoutSky([...list].reverse())
    expect(b).toEqual(a)
  })

  it('puts a lone star where its id says, whatever else exists', () => {
    const alone = layoutSky([project('p_7')]).stars[0]
    const crowd = layoutSky([project('p_7', 5), project('p_far', 9)]).stars.find(
      (s) => s.id === 'p_7',
    )
    expect(crowd?.x).toBe(alone?.x)
    expect(crowd?.y).toBe(alone?.y)
  })

  it('keeps stars apart', () => {
    const { stars } = layoutSky(many(12))
    for (const [i, a] of stars.entries()) {
      for (const b of stars.slice(i + 1)) expect(dist(a, b)).toBeGreaterThan(14)
    }
  })

  it('separates stars whose ids hash alike', () => {
    const { stars } = layoutSky([project('one'), project('two')], () => 42)
    const [a, b] = stars
    expect(a).toBeDefined()
    expect(b).toBeDefined()
    if (a !== undefined && b !== undefined) expect(dist(a, b)).toBeGreaterThan(14)
  })

  it('caps the map at 12 stars, brightest first, and counts the rest', () => {
    const list = [...many(20), project('p_busy', 1, 'needs')]
    const layout = layoutSky(list)
    expect(layout.stars).toHaveLength(MAX_STARS)
    expect(layout.more).toBe(9)
    expect(layout.stars.some((s) => s.id === 'p_busy')).toBe(true)
  })

  it('joins the most recent stars in recency order', () => {
    const layout = layoutSky([project('a', 1), project('b', 4), project('c', 3), project('d', 2)])
    expect(layout.edges).toEqual([
      ['b', 'c'],
      ['c', 'd'],
      ['d', 'a'],
    ])
    expect(layoutSky(many(12)).edges).toHaveLength(MAX_EDGE_STARS - 1)
  })

  it('makes the newest star the biggest', () => {
    const { stars } = layoutSky([project('a', 1), project('b', 9), project('c', 5)])
    const size = (id: string): number => stars.find((s) => s.id === id)?.spike ?? 0
    expect(size('b')).toBeGreaterThan(size('c'))
    expect(size('c')).toBeGreaterThan(size('a'))
  })

  it('keeps every label and star inside the map', () => {
    for (const star of layoutSky(many(12)).stars) {
      const box = boxOf(star, star.spike, star.label, star.state, star.labelLeft)
      expect(box.left).toBeGreaterThanOrEqual(0)
      expect(box.right).toBeLessThanOrEqual(SKY_WIDTH)
    }
  })

  it('does not let the boxes of 12 stars and their labels touch', () => {
    const lists = [
      many(12),
      Array.from({ length: 12 }, (_, i) =>
        project(`id-${String(i * 7)}`, 100 - i, i % 3 === 0 ? 'needs' : 'idle'),
      ).map((p, i) => ({ ...p, name: `A project called number ${String(i)}` })),
    ]
    for (const list of lists) {
      const boxes = layoutSky(list).stars.map((s) =>
        boxOf(s, s.spike, s.label, s.state, s.labelLeft),
      )
      for (const [i, a] of boxes.entries()) {
        for (const b of boxes.slice(i + 1)) {
          const apart =
            a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top
          expect(apart, JSON.stringify([i, a, b])).toBe(true)
        }
      }
    }
  })

  it('cuts long names', () => {
    expect(labelOf('short')).toBe('short')
    expect(labelOf('x'.repeat(40))).toHaveLength(18)
  })

  it('hands back the projects past the cap, newest first', () => {
    const layout = layoutSky(many(15))
    expect(layout.rest.map((p) => p.id)).toEqual(['p_12', 'p_13', 'p_14'])
  })
})

describe('neighbour', () => {
  const stars = layoutSky([project('a', 3), project('b', 2), project('c', 1)]).stars
  const left = [...stars].sort((p, q) => p.x - q.x || p.y - q.y).map((s) => s.id)

  it('steps through the stars left to right, and stops at the ends', () => {
    expect(neighbour(stars, left[0] ?? '', 1)).toBe(left[1])
    expect(neighbour(stars, left[1] ?? '', -1)).toBe(left[0])
    expect(neighbour(stars, left[0] ?? '', -1)).toBe(left[0])
    expect(neighbour(stars, left[2] ?? '', 1)).toBe(left[2])
  })

  it('starts from the first star when the current one is unknown', () => {
    expect(neighbour(stars, 'missing', 1)).toBe(left[0])
    expect(neighbour([], 'missing', 1)).toBeNull()
  })
})
