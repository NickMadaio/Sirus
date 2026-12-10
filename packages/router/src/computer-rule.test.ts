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

  it.each([
    ['what is on my screen?', 'chat'],
    ["what's on my screen right now", 'chat'],
    ['what am I looking at', 'chat'],
    ['describe my window', 'chat'],
    ['what is my battery at?', 'chat'],
    ['how much battery do I have left', 'chat'],
    ['what apps are open?', 'chat'],
    ['which app is in front', 'chat'],
    ['how much disk space is left', 'chat'],
    ['am I online?', 'chat'],
    ['what version of macOS is this', 'chat'],
    ['find the file with my tax return', 'chat'],
    ['where did I save the budget file', 'chat'],
    ['locate my resume pdf', 'chat'],
  ])('routes the read-only question "%s" to %s, not to control', (text, skill) => {
    expect(skillOf(text)).toBe(skill)
  })

  it.each([
    ['click on the Save button on my screen', 'computer'],
    ['launch Mail and tell me what is on my screen', 'computer'],
    ['open Safari and check the battery page', 'computer'],
    ['find the file that has the bug and fix the test', 'code'],
    ['search for the file where tests live and refactor it', 'code'],
    ['what is the latest news on laptop battery recalls', 'research'],
    ['what is on my screen? click the first link', 'computer'],
  ])('still sends "%s" to %s', (text, skill) => {
    expect(skillOf(text)).toBe(skill)
  })

  it.each([
    ['Open Safari and tell me what is on my screen', 'computer'],
    ["what's on my screen, then type hello", 'computer'],
    ['what is on my screen? press return', 'computer'],
    ['what is on my screen, then close the window', 'computer'],
    ['tell me what is on my screen and drag the icon to the dock', 'computer'],
    ['what is on my screen? go to the settings tab', 'computer'],
    ['what is on my screen then select the first item', 'computer'],
    ['what is on my screen, then fill in the form', 'computer'],
    ['what is on my screen then tap Save', 'computer'],
    ['what is on my screen, then enter my name', 'computer'],
    ['what is on my screen, then move the window', 'computer'],
    ['what is on my screen, then write into the text box', 'computer'],
  ])('mixed request "%s" goes to %s', (text, skill) => {
    expect(skillOf(text)).toBe(skill)
  })

  it.each([
    ['Find the file config.json and change the port', 'code'],
    ['locate src/app.ts and rename the function', 'code'],
    ['find the file called notes and delete it', 'code'],
    ['search for the file and update the header', 'code'],
    ['find the folder and create a readme', 'code'],
  ])('edit request "%s" goes to %s, not the Mac question rule', (text, skill) => {
    expect(skillOf(text)).toBe(skill)
  })

  it('an explicit computer skill always wins', () => {
    const features = extractFeatures({ text: 'tell me a joke', explicitSkill: 'computer' })
    expect(decideByTable(features).skill).toBe('computer')
  })
})
