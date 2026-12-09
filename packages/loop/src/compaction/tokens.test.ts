import { describe, expect, it } from 'vitest'
import type { ChatMessage } from '@sirus/contracts'
import { charsPerTokenEstimator, contextTokens, messageTokens, messagesTokens } from './tokens.js'

const estimate = charsPerTokenEstimator(4)
const user = (content: string): ChatMessage => ({ role: 'user', content })

describe('charsPerTokenEstimator', () => {
  it('rounds up and never returns less than zero', () => {
    expect(estimate('')).toBe(0)
    expect(estimate('abcd')).toBe(1)
    expect(estimate('abcde')).toBe(2)
  })

  it('refuses a non-positive ratio', () => {
    expect(() => charsPerTokenEstimator(0)).toThrow(/positive/)
  })
})

describe('messageTokens', () => {
  it('counts content plus a per-message overhead', () => {
    expect(messageTokens(user('a'.repeat(40)), estimate)).toBe(10 + 4)
  })

  it('counts the tool calls of an assistant message', () => {
    const call = { id: 'c1', name: 'read_file', arguments: { path: 'a.txt' } }
    const plain = messageTokens({ role: 'assistant', content: '' }, estimate)
    const withCall = messageTokens({ role: 'assistant', content: '', toolCalls: [call] }, estimate)
    expect(withCall).toBeGreaterThan(plain)
  })

  it('sums a list', () => {
    expect(messagesTokens([user('a'.repeat(40)), user('b'.repeat(40))], estimate)).toBe(28)
  })
})

describe('contextTokens', () => {
  const messages = [user('a'.repeat(400)), user('b'.repeat(400)), user('c'.repeat(400))]
  const each = 104

  it('is the pinned part plus the estimate when nothing is known', () => {
    expect(contextTokens({ messages, pinnedTokens: 50, estimate })).toBe(50 + 3 * each)
  })

  it('trusts a larger count the model reported for the prefix it already saw', () => {
    const lastPrompt = { tokens: 900, messageCount: 2 }
    expect(contextTokens({ messages, pinnedTokens: 50, estimate, lastPrompt })).toBe(900 + each)
  })

  it('keeps the estimate when the runtime reported less (a cached prefix)', () => {
    const lastPrompt = { tokens: 10, messageCount: 2 }
    expect(contextTokens({ messages, pinnedTokens: 50, estimate, lastPrompt })).toBe(50 + 3 * each)
  })

  it('ignores a report that covers more messages than there are', () => {
    const lastPrompt = { tokens: 9000, messageCount: 9 }
    expect(contextTokens({ messages, pinnedTokens: 50, estimate, lastPrompt })).toBe(50 + 3 * each)
  })
})
