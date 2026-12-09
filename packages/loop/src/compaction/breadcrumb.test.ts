import { describe, expect, it } from 'vitest'
import { breadcrumbMessage, parseBreadcrumb } from './breadcrumb.js'

describe('breadcrumb', () => {
  it('names the turns, the session and the lookup tool, then holds the summary', () => {
    const message = breadcrumbMessage({
      sessionId: 'sess_1',
      from: 1,
      to: 17,
      summary: 'We chose X.',
    })
    expect(message.role).toBe('user')
    expect(message.content).toContain('turns 1–17')
    expect(message.content).toContain('session sess_1')
    expect(message.content).toContain('session_lookup')
    expect(message.content.endsWith('\nWe chose X.')).toBe(true)
  })

  it('round-trips', () => {
    const message = breadcrumbMessage({ sessionId: 'sess_1', from: 2, to: 9, summary: 'a\nb\n\nc' })
    expect(parseBreadcrumb(message)).toEqual({
      sessionId: 'sess_1',
      from: 2,
      to: 9,
      summary: 'a\nb\n\nc',
    })
  })

  it('is not fooled by ordinary messages', () => {
    expect(parseBreadcrumb({ role: 'user', content: 'hello' })).toBeUndefined()
    expect(
      parseBreadcrumb({ role: 'assistant', content: '[Earlier conversation (turns 1–2)' }),
    ).toBe(undefined)
  })
})
