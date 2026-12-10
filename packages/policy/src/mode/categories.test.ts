import type { Part } from '../risk.js'
import { SAFE } from '../risk.js'
import { describe, expect, it } from 'vitest'
import { classifyCall } from './categories.js'

const part = (over: Partial<Part> = {}): Part => ({ ...SAFE, text: '', paths: [], ...over })

describe('classifyCall, by tool name', () => {
  it.each([
    ['web_search', 'read'],
    ['read_page', 'read'],
    ['social_search', 'read'],
    ['browser_open', 'read'],
    ['browser_snapshot', 'read'],
    ['browser_read', 'read'],
    ['browser_back', 'read'],
    ['recall', 'read'],
    ['read_note', 'read'],
    ['read_skill_file', 'read'],
    ['use_skill', 'read'],
    ['read_file', 'read'],
    ['list_dir', 'read'],
    ['search_files', 'read'],
    ['find_files', 'read'],
    ['read_document', 'read'],
    ['running_apps', 'read'],
    ['front_app', 'read'],
    ['system_status', 'read'],
    ['write_file', 'file-change'],
    ['edit_file', 'file-change'],
    ['delete_paths', 'file-change'],
    ['run_shell', 'shell'],
    ['browser_click', 'browser-send'],
    ['browser_type', 'browser-send'],
    ['browser_select', 'browser-send'],
    ['computer_snapshot', 'computer-read'],
    ['computer_look', 'computer-read'],
    ['look_at_screen', 'computer-read'],
    ['computer_wait', 'harmless'],
    ['computer_click', 'computer'],
    ['computer_type', 'computer'],
    ['computer_key', 'computer'],
    ['computer_scroll', 'computer'],
    ['computer_paste', 'computer'],
    ['computer_open_app', 'computer'],
    ['computer_open_url', 'computer'],
    ['computer_clipboard_set', 'computer'],
    ['use_computer', 'computer'],
    ['remember', 'memory-add'],
    ['update_note', 'memory-edit'],
    ['get_time', 'harmless'],
    ['delegate', 'harmless'],
    ['clipboard_write', 'other'],
    ['clipboard_read', 'other'],
  ] as const)('%s is %s', (name, category) => {
    const sideEffects = category === 'harmless' ? 'none' : 'local'
    expect(classifyCall(name, sideEffects, [part()]).category).toBe(category)
  })

  it('treats an unknown tool as other even when it claims no side effects', () => {
    expect(classifyCall('mystery', 'none', []).category).toBe('other')
  })

  it.each(['get_time', 'calculate', 'delegate', 'session_lookup', 'computer_wait'])(
    'keeps %s harmless',
    (name) => {
      expect(classifyCall(name, 'none', []).category).toBe('harmless')
    },
  )

  it('treats an unknown tool that touches things as other', () => {
    expect(classifyCall('mystery', 'external', []).category).toBe('other')
  })

  it('treats an unknown tool whose parts change files as a file change', () => {
    const changing = part({
      effects: [{ kind: 'write', paths: [{ path: '/a', zone: 'workspace' }] }],
    })
    expect(classifyCall('mystery', 'local', [changing]).category).toBe('file-change')
  })
})

describe('classifyCall, guarded', () => {
  it('is not guarded for a plain call', () => {
    expect(classifyCall('write_file', 'local', [part()]).guarded).toBe(false)
  })

  it('is guarded by a sensitive part', () => {
    expect(classifyCall('run_shell', 'local', [part({ sensitive: true })]).guarded).toBe(true)
  })

  it('is guarded by a read of a secret place', () => {
    const secret = part({ effects: [{ kind: 'read-sensitive', paths: [] }] })
    expect(classifyCall('run_shell', 'local', [secret]).guarded).toBe(true)
  })

  it.each(['elsewhere', 'protected', 'unknown'] as const)(
    'is guarded by a change in the %s zone',
    (zone) => {
      const outside = part({ effects: [{ kind: 'delete', paths: [{ path: '/x', zone }] }] })
      expect(classifyCall('run_shell', 'local', [outside]).guarded).toBe(true)
    },
  )

  it('is not guarded by a change inside the workspace', () => {
    const inside = part({
      effects: [{ kind: 'write', paths: [{ path: '/p/a', zone: 'workspace' }] }],
    })
    expect(classifyCall('write_file', 'local', [inside]).guarded).toBe(false)
  })

  it('is guarded by a call the gate could not read and no rule may lift', () => {
    const unreadable = part({ tier: 'confirm', liftable: false })
    expect(classifyCall('run_shell', 'local', [unreadable]).guarded).toBe(true)
  })
})

describe('classifyCall, asks the user wrote', () => {
  it('is guarded by a part a confirm rule asked about', () => {
    expect(classifyCall('write_file', 'local', [part({ askedByRule: true })]).guarded).toBe(true)
  })
})
