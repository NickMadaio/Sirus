import { describe, expect, it } from 'vitest'
import { pickModel, tierOf } from './pick-model.js'
import { info, loaded, profile, profilesOf } from './testing.js'

const GB = 1_000_000_000
const small = info('a:4b')
const mid = info('b:27b', { parameterSize: '27B', sizeBytes: 17 * GB })
const big = info('c:70b', { parameterSize: '70B', sizeBytes: 40 * GB })
const coder = info('d-coder:30b', { parameterSize: '30B', sizeBytes: 18 * GB })
const roster = [small, mid, big, coder]
const profiles = profilesOf(
  profile('a:4b', { tier: 'small' }),
  profile('b:27b', { tier: 'standard' }),
  profile('c:70b', { tier: 'large' }),
  profile('d-coder:30b', { tier: 'standard' }),
)

describe('pickModel', () => {
  it('prefers a loaded model that fits the role', () => {
    const pick = pickModel({ role: 'standard', roster, loaded: [loaded('b:27b')], profiles })
    expect(pick).toMatchObject({
      name: 'b:27b',
      isLoaded: true,
      source: 'loaded',
      role: 'standard',
    })
  })

  it('does not pick a loaded model of the wrong tier', () => {
    const pick = pickModel({ role: 'large', roster, loaded: [loaded('a:4b')], profiles })
    expect(pick).toMatchObject({ name: 'c:70b', isLoaded: false, source: 'probed' })
  })

  it('skips a chatOnly model when tools are needed, and allows it when not', () => {
    const chatOnly = profilesOf(profile('a:4b', { tier: 'small', callMode: 'chatOnly' }))
    const input = {
      role: 'small',
      roster: [small],
      loaded: [loaded('a:4b')],
      profiles: chatOnly,
    } as const
    expect(pickModel(input)).toBeUndefined()
    expect(pickModel({ ...input, needsTools: false })?.name).toBe('a:4b')
  })

  it('uses the model the user assigned to a role when nothing fitting is loaded', () => {
    const pick = pickModel({
      role: 'large',
      roster,
      loaded: [],
      profiles,
      settingsRoles: { large: 'b:27b' },
    })
    expect(pick).toMatchObject({ name: 'b:27b', source: 'settings' })
  })

  it('takes the best probed model of the tier: not too slow, a stronger call mode, then faster', () => {
    const three = [info('x:4b'), info('y:4b'), info('z:4b'), info('w:4b')]
    const probed = profilesOf(
      profile('x:4b', { tier: 'small', tooSlow: true }),
      profile('y:4b', { tier: 'small', callMode: 'json', tokensPerSec: 99 }),
      profile('z:4b', { tier: 'small', callMode: 'native', tokensPerSec: 20 }),
      profile('w:4b', { tier: 'small', callMode: 'native', tokensPerSec: 40 }),
    )
    expect(pickModel({ role: 'small', roster: three, loaded: [], profiles: probed })?.name).toBe(
      'w:4b',
    )
  })

  it('judges an unprobed model by its size', () => {
    const pick = pickModel({ role: 'large', roster, loaded: [], profiles: new Map() })
    expect(pick).toMatchObject({ name: 'c:70b', source: 'estimated', tier: 'large' })
    expect(tierOf(small, undefined)).toBe('small')
  })

  it('never picks an unprobed community fine-tune on its own, only a probed or assigned one', () => {
    const community = info('someone/fusion-heretic:27b', {
      parameterSize: '27B',
      sizeBytes: 17 * GB,
    })
    const input = {
      role: 'standard',
      roster: [community],
      loaded: [],
      profiles: new Map(),
    } as const
    expect(pickModel(input)).toBeUndefined()
    const probed = profilesOf(profile('someone/fusion-heretic:27b', { tier: 'standard' }))
    expect(pickModel({ ...input, profiles: probed })?.source).toBe('probed')
    const assigned = pickModel({ ...input, settingsRoles: { standard: community.name } })
    expect(assigned).toMatchObject({ source: 'settings' })
    expect(pickModel({ ...input, loaded: [loaded(community.name)] })?.source).toBe('loaded')
  })

  it('among unprobed models prefers library models, then the smaller (a steady choice)', () => {
    const library = info('lib:27b', { parameterSize: '27B', sizeBytes: 17 * GB })
    const lighter = info('lite:20b', { parameterSize: '20B', sizeBytes: 12 * GB })
    const community = info('someone/x:25b', { parameterSize: '25B', sizeBytes: 15 * GB })
    const pick = pickModel({
      role: 'standard',
      roster: [community, library, lighter],
      loaded: [],
      profiles: new Map(),
    })
    expect(pick?.name).toBe('lite:20b')
  })

  it('finds a coder by its name, else falls back to a standard model', () => {
    expect(pickModel({ role: 'coder', roster, loaded: [], profiles })?.name).toBe('d-coder:30b')
    const without = pickModel({ role: 'coder', roster: [small, mid], loaded: [], profiles })
    expect(without).toMatchObject({ name: 'b:27b', role: 'standard' })
  })

  it('finds a vision model only from its profile, with no fallback', () => {
    const seeing = profilesOf(profile('a:4b', { tier: 'small', vision: true }))
    expect(pickModel({ role: 'vision', roster: [small], loaded: [], profiles: seeing })?.name).toBe(
      'a:4b',
    )
    expect(pickModel({ role: 'vision', roster, loaded: [], profiles })).toBeUndefined()
  })

  it('falls back to a neighbouring tier, and returns nothing for an empty roster', () => {
    const pick = pickModel({ role: 'large', roster: [small], loaded: [], profiles })
    expect(pick).toMatchObject({ name: 'a:4b', role: 'small' })
    expect(pickModel({ role: 'small', roster: [], loaded: [], profiles })).toBeUndefined()
  })

  it('never names a model that is not in the roster or settings', () => {
    const pick = pickModel({
      role: 'standard',
      roster: [small],
      loaded: [],
      profiles,
      settingsRoles: { standard: 'ghost:1b' },
    })
    expect(pick?.name).toBe('a:4b')
  })
})
