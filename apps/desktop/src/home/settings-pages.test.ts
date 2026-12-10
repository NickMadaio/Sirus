import { describe, expect, it } from 'vitest'
import { pageInfo, visibleGroups } from './settings-pages.js'

describe('settings pages', () => {
  it('hides pages that need the desktop app in a plain browser', () => {
    const ids = visibleGroups(false).flatMap((group) => group.pages.map((page) => page.id))
    expect(ids).not.toContain('quit')
    expect(ids).toContain('models')
    const inApp = visibleGroups(true).flatMap((group) => group.pages.map((page) => page.id))
    expect(inApp).toContain('quit')
  })

  it('lists Skills under Personalization, in the browser too', () => {
    const work = visibleGroups(false).find((group) => group.label === 'Personalization')
    expect(work?.pages.map((page) => page.id)).toContain('skills')
    expect(pageInfo('skills').title).toBe('Skills')
  })

  it('lists Permissions under Personalization, in the browser too', () => {
    const work = visibleGroups(false).find((group) => group.label === 'Personalization')
    expect(work?.pages.map((page) => page.id)).toContain('permissions')
    expect(pageInfo('permissions').title).toBe('Permissions')
  })

  it('finds a page by id', () => {
    expect(pageInfo('brain').label).toBe('Brain')
  })
})
