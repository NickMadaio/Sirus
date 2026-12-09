import { describe, expect, it } from 'vitest'
import { decideByTable } from './policy.js'
import { extractFeatures } from './features.js'

const skillOf = (text: string, gitRepo = false): string =>
  decideByTable(extractFeatures({ text, gitRepo })).skill

describe('the computer rule', () => {
  it.each([
    'open Safari and find the flight status',
    'launch the Mail app',
    'click on the blue button',
    'what is on my screen?',
    'change a setting in System Settings',
  ])('routes "%s" to the computer skill', (text) => {
    expect(skillOf(text)).toBe('computer')
  })

  it.each([
    ['open notes.md and fix the typo', 'code'],
    ['fix the failing test in src/utils.ts', 'code'],
    ['what is the latest news on solar panels', 'research'],
    ['tell me a joke', 'chat'],
  ])('leaves "%s" to %s', (text, skill) => {
    expect(skillOf(text)).toBe(skill)
  })

  it('an explicit computer skill always wins', () => {
    const features = extractFeatures({ text: 'tell me a joke', explicitSkill: 'computer' })
    expect(decideByTable(features).skill).toBe('computer')
  })
})
