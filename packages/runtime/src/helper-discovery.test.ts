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

  describe('inside SIRUS.app', () => {
    const MACOS = '/Applications/SIRUS.app/Contents/MacOS'
    const BUNDLED = join('/Applications/SIRUS.app/Contents/Helpers', HELPER_BINARY)

    it('looks in Contents/Helpers after config and environment, before the data folder', () => {
      expect(
        helperCandidates(
          lookup({
            moduleDir: MACOS,
            explicit: '/a/helper',
            env: { SIRUS_HELPER_PATH: '/b/h' },
            exists: (p) => !p.endsWith('.git'),
          }),
        ),
      ).toEqual(['/a/helper', '/b/h', BUNDLED, IN_DATA])
    })

    it('prefers the bundled helper over one in the data folder', () => {
      expect(discoverHelper(lookup({ moduleDir: MACOS }))).toBe(BUNDLED)
    })

    it('does not treat a plain MacOS folder outside an app as a bundle', () => {
      const noGit = (p: string) => !p.endsWith('.git')
      expect(
        helperCandidates(lookup({ moduleDir: '/tmp/x/Contents/MacOS', exists: noGit })),
      ).toEqual([IN_DATA])
    })

    it('does not treat a checkout path as a bundle', () => {
      expect(helperCandidates(lookup({ exists: (p) => !p.endsWith('.git') }))).toEqual([IN_DATA])
    })
  })
})
