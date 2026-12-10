import { describe, expect, it } from 'vitest'
import { mentionsApp } from './app-mention.js'
import { decideByTable } from './policy.js'
import { extractFeatures } from './features.js'

const APPS = [
  'Claude', 'Spotify', 'Safari', 'Visual Studio Code', 'Zoom', 'Slack', 'Notes', 'Mail', 'News',
  'Home', 'Books', 'Tips', 'Contacts', 'Passwords', 'Terminal', 'Music',
] // prettier-ignore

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
    'close Spotify and open Slack',
    'set Claude to max effort',
    'turn on dark mode in Claude',
    'open the Notes app',
    'open Mail',
    'quit Music',
    'open Spotify.',
    'can you go into claude and change the permission mode to plan',
    'go into Spotify and turn the volume down',
    'get into Slack and mute the channel',
    'in Claude, change the permission mode to plan',
    'In Spotify, turn on shuffle',
    'inside Zoom, mute my mic',
    'on Safari click the reload button',
    'change the permission mode of my claude session to plan',
    'switch my Spotify window to full screen',
    'close the Slack tab in my Safari window',
    'set the effort for my Claude chat to max',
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
    'open the news',
    'go to the news site and summarize it',
    'turn on the news',
    'go to the home page of the repo',
    'open the mail server config in my repo',
    'switch to the mail branch',
    'open the passwords file',
    'Open the Books tab in the app UI',
    'use the tips from my notes',
    'go to Contacts page of the website',
    'open the terminal and run npm test',
    'tell me about claude shannon',
    'go into detail about claude',
    'in claude shannon’s paper, what is entropy',
    'who is claude monet',
    'change the title of my claude shannon book report',
    'update my claude shannon notes',
    'summarize my claude session logs in this repo',
    'in Spotify, what is a playlist',
    'go into the news and the home page of the repo',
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

  it.each([
    'open the news',
    'switch to the mail branch',
    'open the passwords file',
    'open the mail server config in my repo',
  ])('does not steal "%s" for the computer skill', (text) => {
    expect(skillOf(text)).not.toBe('computer')
  })

  it('does nothing without app names', () => {
    expect(skillOf("set Claude's effort to max", [])).not.toBe('computer')
  })
})
