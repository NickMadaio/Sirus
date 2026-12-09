import { describe, expect, it } from 'vitest'
import { extraKeys, shortcutKeys, shortcutLabel } from './shortcut-keys.js'

describe('shortcut keys', () => {
  it('reads the default shortcut', () => {
    expect(shortcutKeys('Control+Option+Space')).toEqual(['control', 'option', 'space'])
    expect(shortcutLabel('Control+Option+Space')).toBe('Control + Option + Space')
  })

  it('maps common aliases onto the Mac key names', () => {
    expect(shortcutKeys('Ctrl+Alt+Cmd+K')).toEqual(['control', 'option', 'command', 'k'])
    expect(shortcutKeys('CommandOrControl+Shift+J')).toEqual(['command', 'shift', 'j'])
  })

  it('ignores stray separators', () => {
    expect(shortcutKeys('Control++Space+')).toEqual(['control', 'space'])
  })

  it('lists keys the fragment cannot show', () => {
    expect(extraKeys('Control+Option+K')).toEqual(['k'])
    expect(extraKeys('Control+Option+Space')).toEqual([])
  })
})
