import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { HELPER_BINARY, discoverHelper, helperCandidates } from './helper-discovery.js'

const DATA = '/data/sirus'
const MODULE_DIR = '/work/checkout/packages/runtime/src'
const IN_DATA = join(DATA, 'helpers', HELPER_BINARY)
const IN_CHECKOUT = join('/work/checkout', 'helpers', 'mac', 'build', HELPER_BINARY)

const lookup = (extra: Partial<Parameters<typeof helperCandidates>[0]> = {}) => ({
  env: {},
  dataDir: DATA,
  moduleDir: MODULE_DIR,
  exists: () => true,
  ...extra,
})

describe('helper discovery', () => {
  it('lists the places in order: config, environment, data folder, checkout', () => {
    expect(
      helperCandidates(lookup({ explicit: '/a/helper', env: { SIRUS_HELPER_PATH: '/b/h' } })),
    ).toEqual(['/a/helper', '/b/h', IN_DATA, IN_CHECKOUT])
  })

  it('skips blank values', () => {
    expect(helperCandidates(lookup({ explicit: '', env: { SIRUS_HELPER_PATH: '' } }))).toEqual([
      IN_DATA,
      IN_CHECKOUT,
    ])
  })

  it('takes the first place that exists', () => {
    const found = discoverHelper(
      lookup({
        explicit: '/a/helper',
        env: { SIRUS_HELPER_PATH: '/b/h' },
        exists: (p) => p === '/b/h' || p === IN_CHECKOUT,
      }),
    )
    expect(found).toBe('/b/h')
  })

  it('falls back to the dev checkout, found relative to the module', () => {
    expect(
      discoverHelper(lookup({ exists: (p) => p === IN_CHECKOUT || p === '/work/checkout/.git' })),
    ).toBe(IN_CHECKOUT)
  })

  it('ignores the checkout when there is no .git above the module', () => {
    expect(helperCandidates(lookup({ exists: (p) => !p.endsWith('.git') }))).toEqual([IN_DATA])
  })

  it('ignores the checkout when the code is installed under node_modules', () => {
    const installed = '/work/app/node_modules/@sirus/runtime/dist'
    expect(helperCandidates(lookup({ moduleDir: installed }))).toEqual([IN_DATA])
  })

  it('returns undefined when nothing exists', () => {
    expect(discoverHelper(lookup({ exists: () => false }))).toBeUndefined()
  })
})
