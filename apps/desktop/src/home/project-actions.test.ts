import { describe, expect, it } from 'vitest'
import { projectActionItems, REMOVE_BODY, removeTitle } from './project-actions.js'

describe('projectActionItems', () => {
  it('gives a folder project all three actions, remove last and dangerous', () => {
    const items = projectActionItems('folder', true)
    expect(items.map((i) => i.id)).toEqual(['reveal', 'rename', 'remove'])
    expect(items.map((i) => i.danger)).toEqual([false, false, true])
    expect(items[2]?.label).toBe('Remove from SIRUS')
  })

  it('gives General only Show in Finder', () => {
    expect(projectActionItems('general', true).map((i) => i.id)).toEqual(['reveal'])
    expect(projectActionItems('general', false)).toEqual([])
  })

  it('hides Show in Finder where the shell cannot do it', () => {
    expect(projectActionItems('folder', false).map((i) => i.id)).toEqual(['rename', 'remove'])
  })

  it('says what removing does', () => {
    expect(removeTitle('Notes')).toBe('Remove “Notes” from SIRUS?')
    expect(REMOVE_BODY).toContain('chats move to General')
    expect(REMOVE_BODY).toContain('files stay on your Mac')
  })
})
