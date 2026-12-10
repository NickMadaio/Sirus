import { describe, expect, it } from 'vitest'
import { attachmentKind, extractFeatures } from './features.js'

describe('attachmentKind', () => {
  it.each([
    ['photo.JPG', 'image'],
    ['scan.pdf', 'pdf'],
    ['main.rs', 'code'],
    ['notes.md', 'text'],
    ['archive.zip', 'other'],
    ['README', 'other'],
  ])('%s is %s', (name, kind) => {
    expect(attachmentKind(name)).toBe(kind)
  })
})

describe('extractFeatures', () => {
  it('trims, measures and lists attachment kinds once', () => {
    const features = extractFeatures({
      text: '  hello  ',
      attachments: ['a.png', 'b.png', 'c.pdf'],
      gitRepo: true,
      explicitSkill: 'code',
    })
    expect(features).toEqual({
      text: 'hello',
      length: 5,
      attachments: ['image', 'pdf'],
      gitRepo: true,
      appMention: false,
      explicitSkill: 'code',
    })
  })

  it('defaults to no attachments, no repo and no explicit skill', () => {
    expect(extractFeatures({ text: 'x' })).toEqual({
      text: 'x',
      length: 1,
      attachments: [],
      gitRepo: false,
      appMention: false,
    })
  })
})
