import { describe, expect, it } from 'vitest'
import { abbreviateHome, folderLabel, homeOf, middleEllipsize } from './project-paths.js'

describe('project paths', () => {
  it('finds the home folder of a path, whatever the user is called', () => {
    expect(homeOf('/Users/sam/SIRUS/Notes')).toBe('/Users/sam')
    expect(homeOf('/home/lee/code')).toBe('/home/lee')
    expect(homeOf('C:\\Users\\kim\\Docs')).toBe('C:\\Users\\kim')
    expect(homeOf('/Users/sam')).toBe('/Users/sam')
    expect(homeOf('/Volumes/Work/code')).toBeNull()
    expect(homeOf('/Users')).toBeNull()
  })

  it('writes home as ~ and leaves other paths alone', () => {
    expect(abbreviateHome('/Users/sam/SIRUS/Notes')).toBe('~/SIRUS/Notes')
    expect(abbreviateHome('/Users/sam')).toBe('~')
    expect(abbreviateHome('C:\\Users\\kim\\Docs')).toBe('~\\Docs')
    expect(abbreviateHome('/Volumes/Work')).toBe('/Volumes/Work')
  })

  it('keeps both ends of long text and short text whole', () => {
    expect(middleEllipsize('short', 10)).toBe('short')
    const cut = middleEllipsize('~/Projects/clients/acme/website/redesign', 20)
    expect(cut).toHaveLength(20)
    expect(cut).toContain('…')
    expect(cut.startsWith('~/Proj')).toBe(true)
    expect(cut.endsWith('redesign')).toBe(true)
    expect(middleEllipsize('abcdefghij', 3)).toBe('abcdefghij')
  })

  it('labels a folder', () => {
    expect(folderLabel('/Users/sam/SIRUS/Research')).toBe('~/SIRUS/Research')
    expect(
      folderLabel('/Users/sam/a/very/long/path/to/some/deeply/nested/folder', 24),
    ).toHaveLength(24)
  })
})
