import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const settings = readFileSync(
  fileURLToPath(new URL('../styles/settings.css', import.meta.url)),
  'utf8',
)

describe('settings blocks never trap fixed menus', () => {
  it('lets the slide-in end without a lingering transform (fill backwards, not both)', () => {
    const decl =
      /\.settings-page\.is-open \.sp-rise\s*\{[^}]*?\n\s*(animation:\s*sp-rise[^;]*);/.exec(
        settings,
      )
    expect(decl?.[1]).toMatch(/\bbackwards\b/)
    expect(decl?.[1]).not.toMatch(/\b(both|forwards)\b/)
  })
})
