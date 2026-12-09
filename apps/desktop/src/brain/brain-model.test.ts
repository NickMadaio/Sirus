import { describe, expect, it, vi } from 'vitest'
import type { BrainNote } from '@sirus/app-api'
import { agoText, folderOf, linkResolver, noteCountText } from './brain-model.js'

const note: BrainNote = {
  path: 'a.md',
  title: 'A',
  tags: [],
  body: '',
  truncated: false,
  modifiedMs: 0,
  links: [
    { target: 'beta', path: 'Inbox/Beta.md' },
    { target: 'missing', path: null },
  ],
}

describe('linkResolver', () => {
  it('finds a target by the same key the core uses', () => {
    const open = vi.fn()
    const links = linkResolver(note, open)
    expect(links.resolve('Beta')).toBe('Inbox/Beta.md')
    expect(links.resolve('Beta#Part|alias')).toBe('Inbox/Beta.md')
    expect(links.resolve('Missing')).toBeNull()
    expect(links.resolve('Other')).toBeNull()
    links.open('x.md')
    expect(open).toHaveBeenCalledWith('x.md')
  })
})

describe('text helpers', () => {
  it('says how long ago', () => {
    const now = 10_000_000_000
    expect(agoText(now - 5_000, now)).toBe('just now')
    expect(agoText(now - 5 * 60_000, now)).toBe('5 min ago')
    expect(agoText(now - 3 * 3_600_000, now)).toBe('3 h ago')
    expect(agoText(now - 2 * 86_400_000, now)).toBe('2 d ago')
  })

  it('names the folder and counts notes', () => {
    expect(folderOf('Projects/Alpha.md')).toBe('Projects')
    expect(folderOf('Alpha.md')).toBe('')
    expect(noteCountText(1)).toBe('1 note')
    expect(noteCountText(12)).toBe('12 notes')
  })
})
