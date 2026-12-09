import { describe, expect, it } from 'vitest'
import { parsePackageVersion, readCliVersion } from './version.js'

describe('parsePackageVersion', () => {
  it('extracts the version', () => {
    expect(parsePackageVersion('{"name":"x","version":"1.2.3"}')).toBe('1.2.3')
  })

  it.each(['not json', '{}', '{"version":""}', '{"version":7}', 'null'])(
    'rejects %s with a clear error',
    (text) => {
      expect(() => parsePackageVersion(text)).toThrow(/package\.json/)
    },
  )
})

describe('readCliVersion', () => {
  it('reads this package version', () => {
    expect(readCliVersion()).toMatch(/^\d+\.\d+\.\d+/)
  })
})
