import { extractFeatures, type RoutedDecision } from '@sirus/router'
import { describe, expect, it } from 'vitest'
import type { DecisionRecord } from './decision-routing.js'
import { locksFor, settle } from './decision-step.js'

const features = (text: string, attachments: string[] = [], appNames: string[] = []) =>
  extractFeatures({ text, attachments, appNames })

const asked = {
  skill: 'chat',
  role: 'vision',
  reason: 'an image is attached',
  source: 'table',
  table: { skill: 'chat', role: 'vision', reason: '', confidence: 'high', matched: ['vision'] },
} as RoutedDecision

const record: DecisionRecord = {
  model: 'tev1:0.8b',
  skill: 'code',
  role: 'coder',
  stay: false,
  clarify: false,
  confidence: 0.9,
}

describe('locksFor', () => {
  it('locks vision for an attached image', () => {
    expect(locksFor(features('look', ['a.png']), { computerOn: true, userModel: false })).toEqual({
      skill: true,
      role: true,
    })
  })
  it('locks the computer skill for a named app, only when it can run', () => {
    const f = features('open Safari', [], ['Safari'])
    expect(locksFor(f, { computerOn: true, userModel: false }).skill).toBe(true)
    expect(locksFor(f, { computerOn: false, userModel: false }).skill).toBe(false)
  })
  it('locks the role for the user own model pick, not the skill', () => {
    expect(locksFor(features('hi'), { computerOn: true, userModel: true })).toEqual({
      skill: false,
      role: true,
    })
  })
  it('locks nothing for a plain request or a document', () => {
    const none = { skill: false, role: false }
    expect(locksFor(features('hello'), { computerOn: true, userModel: false })).toEqual(none)
    expect(locksFor(features('x', ['a.pdf']), { computerOn: true, userModel: false })).toEqual(none)
  })
})

describe('settle', () => {
  it('lays the decision over the rules when nothing is locked', () => {
    expect(settle(asked, record)).toMatchObject({
      skill: 'code',
      role: 'coder',
      source: 'decision',
    })
  })
  it('keeps what a hard fact fixed', () => {
    const locks = { skill: true, role: true }
    expect(settle(asked, record, locks)).toBe(asked)
    const roleOnly = settle(asked, record, { skill: false, role: true })
    expect(roleOnly).toMatchObject({ skill: 'code', role: 'vision' })
  })
})
