import { describe, expect, it } from 'vitest'
import { mentionsApp } from './app-mention.js'
import { decideByTable } from './policy.js'
import { extractFeatures } from './features.js'

const APPS = ['Claude', 'Spotify', 'Safari', 'Visual Studio Code', 'Notes', 'Zoom']

describe('mentionsApp', () => {
  it.each([
    "change Claude's effort level to max",
    "set Claude's effort to max",
    'change the theme in Spotify',
    'turn on dark mode in Spotify',
    'switch the effort level in the Claude app settings',
    'open Spotify and play something',
    'mute the sound in Zoom',
    'toggle word wrap in Visual Studio Code',
    'can you adjust Spotify’s crossfade',
  ])('"%s" is about operating an app', (text) => {
    expect(mentionsApp(text, APPS)).toBe(true)
  })

  it.each([
    'claude code bug in my repo',
    'fix the claude code hook in my repo',
    "what is Claude's context window",
    'tell me about Spotify',
    'open notes.md and fix the typo',
    'change the bug in Claude code',
    'explain how Safari renders text',
    'turn this into a poem',
  ])('"%s" is not', (text) => {
    expect(mentionsApp(text, APPS)).toBe(false)
  })

  it('is false without app names', () => {
    expect(mentionsApp("change Claude's effort", [])).toBe(false)
  })

  it('treats names as literal text, not patterns', () => {
    expect(mentionsApp('open C++ now', ['C++'])).toBe(true)
    expect(mentionsApp('open anything', ['(.*)'])).toBe(false)
  })
})

describe('routing with installed apps', () => {
  const skillOf = (text: string, appNames: readonly string[] = APPS): string =>
    decideByTable(extractFeatures({ text, appNames })).skill

  it('sends app-operating requests to the computer skill', () => {
    expect(skillOf("set Claude's effort to max")).toBe('computer')
    expect(skillOf('change the theme in Spotify')).toBe('computer')
  })

  it('keeps code requests on code', () => {
    expect(skillOf('claude code bug in my repo')).toBe('code')
  })

  it('does nothing without app names', () => {
    expect(skillOf("set Claude's effort to max", [])).not.toBe('computer')
  })
})
