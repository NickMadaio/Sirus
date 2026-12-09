import { describe, expect, it } from 'vitest'
import { thinkFor } from './think.js'

describe('thinkFor', () => {
  const optional = { thinking: 'optional', thinkLevels: [] } as const

  it('is false for json mode when thinking can be switched off', () => {
    expect(thinkFor('json', optional)).toBe(false)
  })

  it('sends nothing to a model that has no thinking', () => {
    expect(thinkFor('json', { thinking: 'none', thinkLevels: [] })).toBeUndefined()
  })

  it('uses the lowest level for a model that cannot turn thinking off', () => {
    expect(thinkFor('json', { thinking: 'forced', thinkLevels: ['low', 'high'] })).toBe('low')
    expect(thinkFor('json', { thinking: 'forced', thinkLevels: [] })).toBeUndefined()
  })

  it.each(['native', 'text', 'chatOnly'] as const)(
    'switches thinking off in %s mode too',
    (mode) => {
      expect(thinkFor(mode, optional)).toBe(false)
    },
  )

  it.each(['native', 'text', 'chatOnly'] as const)(
    'still sends nothing to a %s-mode model without thinking',
    (mode) => {
      expect(thinkFor(mode, { thinking: 'none', thinkLevels: [] })).toBeUndefined()
    },
  )
})
