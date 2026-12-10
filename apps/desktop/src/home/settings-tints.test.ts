import { describe, expect, it } from 'vitest'
import { PAGE_GROUPS } from './settings-pages.js'
import { pageTint } from './settings-tints.js'

describe('pageTint', () => {
  it('gives every page a palette token', () => {
    for (const group of PAGE_GROUPS) {
      for (const page of group.pages) expect(pageTint(page.id)).toMatch(/^var\(--skill-\w+-rgb\)$/)
    }
  })

  it('maps web search to research green and computer use to computer peach', () => {
    expect(pageTint('search')).toBe('var(--skill-research-rgb)')
    expect(pageTint('computer')).toBe('var(--skill-computer-rgb)')
  })
})
