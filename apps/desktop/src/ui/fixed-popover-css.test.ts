import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const settings = readFileSync(
  fileURLToPath(new URL('../styles/settings.css', import.meta.url)),
  'utf8',
)

describe('settings blocks never trap fixed menus', () => {
  it('lets the slide-in end without a lingering transform (fill backwards, not both)', () => {
    const rule = /\.settings-page\.is-open \.sp-rise\s*\{[^}]*animation:\s*sp-rise[^;]*;/.exec(
      settings,
    )
    expect(rule?.[0]).toMatch(/\bbackwards\b/)
    expect(rule?.[0]).not.toMatch(/\b(both|forwards)\b/)
  })
})
