import type { Settings } from '@sirus/app-api'
import { describe, expect, it } from 'vitest'
import { isDirty, isLocalUrl, optionalText, withRole, withRoots } from './settings-edit.js'

const base: Settings = {
  runtime: { kind: 'ollama', baseUrl: 'http://127.0.0.1:11434' },
  orchestrator: false,
  search: { ddgs: true },
  shortcut: 'Control+Option+Space',
  workspaceRoots: [],
}

describe('settings edits', () => {
  it('splits folders by line and drops blanks', () => {
    expect(withRoots(base, ' /a \n\n/b\n').workspaceRoots).toEqual(['/a', '/b'])
  })

  it('sets and clears a role without touching the others', () => {
    const one = withRole(base, 'coder', 'qwen')
    const two = withRole(one, 'small', 'tiny')
    expect(two.roles).toEqual({ coder: 'qwen', small: 'tiny' })
    expect(withRole(withRole(two, 'coder', ''), 'small', '').roles).toBeUndefined()
  })

  it('drops an optional key when the text is blank', () => {
    const set = optionalText(base, 'defaultModel', ' x ')
    expect(set.defaultModel).toBe('x')
    expect('defaultModel' in optionalText(set, 'defaultModel', ' ')).toBe(false)
  })

  it('notices a changed draft or folder list', () => {
    expect(isDirty(base, base, '')).toBe(false)
    expect(isDirty(base, { ...base, shortcut: 'X' }, '')).toBe(true)
    expect(isDirty(base, base, '/a')).toBe(true)
  })

  it('tells local runtime addresses from remote ones', () => {
    expect(isLocalUrl('http://localhost:11434')).toBe(true)
    expect(isLocalUrl('http://127.0.0.1:1')).toBe(true)
    expect(isLocalUrl('http://example.org')).toBe(false)
    expect(isLocalUrl('nonsense')).toBe(false)
  })
})
