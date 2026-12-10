import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const read = (name: string): string =>
  readFileSync(fileURLToPath(new URL(`../styles/${name}`, import.meta.url)), 'utf8')

describe('the floating chat bar window stays see-through', () => {
  const css = read('chatbar.css')

  it('clears the ink that base.css puts on <html>', () => {
    expect(read('base.css')).toMatch(/html\s*\{[^}]*background:\s*var\(--ink\)/)
    expect(css).toMatch(
      /html:has\(body\.win-chatbar\.in-shell\)\s*\{[^}]*background:\s*transparent/,
    )
  })

  it('turns off the star field that sky.css draws on body', () => {
    expect(read('sky.css')).toMatch(/body::before/)
    expect(css).toMatch(
      /body\.win-chatbar\.in-shell::before,\s*body\.win-chatbar\.in-shell::after\s*\{[^}]*content:\s*none/,
    )
  })
})
