import { describe, expect, it } from 'vitest'
import { skyEyebrow, skyPhase, skyStatus } from './greeting.js'

describe('skyPhase', () => {
  it('names the sky by the hour', () => {
    expect(skyPhase(5)).toBe('Dawn sky')
    expect(skyPhase(10)).toBe('Dawn sky')
    expect(skyPhase(11)).toBe('Day sky')
    expect(skyPhase(17)).toBe('Day sky')
    expect(skyPhase(18)).toBe('Evening sky')
    expect(skyPhase(22)).toBe('Evening sky')
    expect(skyPhase(23)).toBe('Late sky')
    expect(skyPhase(0)).toBe('Late sky')
    expect(skyPhase(4)).toBe('Late sky')
  })
})

describe('skyStatus', () => {
  const counts = (projects: number, lit: number, waiting: number) => ({ projects, lit, waiting })

  it('states real status, never a pleasantry', () => {
    const status = skyStatus(19, counts(5, 3, 1))
    expect(status.phase).toBe('Evening sky')
    expect(status.headline).toBe('Three stars are lit.')
    expect(status.sub).toBe('1 is waiting on you.')
    expect(status.waiting).toBe(true)
  })

  it('handles one, none and many', () => {
    expect(skyStatus(12, counts(2, 1, 0)).headline).toBe('One star is lit.')
    expect(skyStatus(12, counts(2, 0, 0)).headline).toBe('The sky is clear.')
    expect(skyStatus(12, counts(20, 14, 0)).headline).toBe('14 stars are lit.')
  })

  it('says who is waiting, or that nothing is', () => {
    expect(skyStatus(12, counts(3, 2, 2)).sub).toBe('2 are waiting on you.')
    const quiet = skyStatus(12, counts(3, 2, 0))
    expect(quiet.sub).toBe('Nothing needs you.')
    expect(quiet.waiting).toBe(false)
  })

  it('invites a first folder when there are no projects', () => {
    const first = skyStatus(9, counts(0, 0, 0))
    expect(first.headline).toBe('A clear sky.')
    expect(first.sub).toBe('Add a folder and SIRUS lights its first star.')
    expect(first.waiting).toBe(false)
  })
})

describe('skyEyebrow', () => {
  const date = new Date(2026, 11, 10, 19, 0)
  it('joins the sky, the date and the active count', () => {
    expect(skyEyebrow('Evening sky', date, 3)).toBe('Evening sky · Thu 10 Dec · 3 active')
  })
  it('leaves the count out when nothing is active', () => {
    expect(skyEyebrow('Day sky', date, 0)).toBe('Day sky · Thu 10 Dec')
  })
})
