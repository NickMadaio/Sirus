import type { Settings } from '@sirus/app-api'
import { describe, expect, it } from 'vitest'
import {
  defaultModeOf,
  disabledSkills,
  isDirty,
  isLocalUrl,
  optionalText,
  withDefaultMode,
  withRole,
  withProjectTrusted,
  withRoots,
  withSkillOn,
  trustedProjects,
} from './settings-edit.js'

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

  it('is not dirty once the core answers a save with the same settings in its own key order', () => {
    const edited = { ...withSkillOn(base, 'b', false), shortcut: 'X' }
    const reordered = Object.fromEntries(Object.entries(edited).reverse()) as typeof edited
    expect(isDirty(reordered, edited, edited.workspaceRoots.join('\n'))).toBe(false)
  })

  it('tells local runtime addresses from remote ones', () => {
    expect(isLocalUrl('http://localhost:11434')).toBe(true)
    expect(isLocalUrl('http://127.0.0.1:1')).toBe(true)
    expect(isLocalUrl('http://example.org')).toBe(false)
    expect(isLocalUrl('nonsense')).toBe(false)
  })
})

describe('skill switches', () => {
  it('switches a skill off and back on without leaving a trace', () => {
    const off = withSkillOn(base, 'b', false)
    expect(disabledSkills(off)).toEqual(['b'])
    const back = withSkillOn(off, 'b', true)
    expect(back).toEqual(base)
    expect('skills' in back).toBe(false)
    expect(isDirty(base, back, '')).toBe(false)
  })

  it('keeps the list sorted and free of duplicates, and never changes its input', () => {
    const one = withSkillOn(base, 'zeta', false)
    const two = withSkillOn(withSkillOn(one, 'alpha', false), 'alpha', false)
    expect(disabledSkills(two)).toEqual(['alpha', 'zeta'])
    expect(disabledSkills(one)).toEqual(['zeta'])
    expect(base.skills).toBeUndefined()
  })
})

describe('project trust', () => {
  it('trusts and untrusts a project without leaving a trace, and keeps the switched-off names', () => {
    const on = withProjectTrusted(base, 'p1', true)
    expect(trustedProjects(on)).toEqual(['p1'])
    expect(on.skills).toEqual({ disabled: [], trustedProjects: ['p1'] })
    const both = withSkillOn(on, 'a', false)
    expect(both.skills).toEqual({ disabled: ['a'], trustedProjects: ['p1'] })
    expect(withProjectTrusted(both, 'p1', false).skills).toEqual({
      disabled: ['a'],
      trustedProjects: [],
    })
    expect(withProjectTrusted(on, 'p1', false)).toEqual(base)
    expect(isDirty(base, withProjectTrusted(on, 'p1', false), '')).toBe(false)
  })

  it('sorts, drops duplicates, and never changes its input', () => {
    const two = withProjectTrusted(withProjectTrusted(base, 'b', true), 'a', true)
    expect(trustedProjects(withProjectTrusted(two, 'a', true))).toEqual(['a', 'b'])
    expect(base.skills).toBeUndefined()
  })
})

describe('the default permission mode', () => {
  it('is smart until one is chosen', () => {
    expect(defaultModeOf(base)).toBe('smart')
    expect(defaultModeOf({ ...base, permissions: { defaultMode: 'plan' } })).toBe('plan')
  })

  it('is saved when it is not the built-in one, and dropped when it is', () => {
    const chosen = withDefaultMode(base, 'edits')
    expect(chosen.permissions).toEqual({ defaultMode: 'edits' })
    const back = withDefaultMode(chosen, 'smart')
    expect('permissions' in back).toBe(false)
    expect(isDirty(base, back, '')).toBe(false)
  })

  it('does not change the other settings', () => {
    expect(withDefaultMode(base, 'auto')).toEqual({ ...base, permissions: { defaultMode: 'auto' } })
  })
})
