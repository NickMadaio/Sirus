import type { ChatMessage } from '@sirus/contracts'
import { describe, expect, it } from 'vitest'
import {
  REPLY_RESERVE_TOKENS,
  contextAdvice,
  neededContext,
  tooSmallMessage,
} from './context-guard.js'
import { loadedModel } from './testing/models.js'

const history: readonly ChatMessage[] = [
  { role: 'user', content: 'x'.repeat(4000) },
  { role: 'assistant', content: 'y'.repeat(4000) },
]

const parts = { pinnedTokens: 6000, history, text: 'z'.repeat(400) }

describe('neededContext', () => {
  it('adds the pinned prompt, the history and the new text, then a reply reserve', () => {
    const needed = neededContext(parts, 32_768)
    // 6000 pinned + ~2000 history (+ per-message overhead) + 100 text + the reserve
    expect(needed).toBeGreaterThan(6000 + 2000 + 100 + REPLY_RESERVE_TOKENS - 1)
    expect(needed).toBeLessThan(6000 + 2000 + 100 + REPLY_RESERVE_TOKENS + 100)
  })

  it('is just pinned + text + reserve for an empty chat', () => {
    expect(neededContext({ pinnedTokens: 5000, history: [], text: 'hi' }, 8192)).toBe(
      5000 + 1 + REPLY_RESERVE_TOKENS,
    )
  })

  it('counts only the share of the history that would be kept in a small window', () => {
    const big: readonly ChatMessage[] = [{ role: 'user', content: 'x'.repeat(400_000) }]
    const needed = neededContext({ pinnedTokens: 1000, history: big, text: '' }, 8192)
    expect(needed).toBe(1000 + 4096 + REPLY_RESERVE_TOKENS)
  })
})

const mine = new Set(['mine:9b'])
const base = {
  parts: { pinnedTokens: 10_000, history: [] as readonly ChatMessage[], text: 'hi' },
  chosen: { name: 'mine:9b', numCtx: 4096, maxContext: 262_144 as number | undefined },
  loaded: [] as ReturnType<typeof loadedModel>[],
  owned: mine,
  isChat: () => true,
}

describe('contextAdvice', () => {
  it('is fine when the context holds the prompt and a reply', () => {
    expect(contextAdvice({ ...base, chosen: { ...base.chosen, numCtx: 16_384 } })).toEqual({
      kind: 'fits',
    })
  })

  it('prefers another loaded model whose context fits', () => {
    const advice = contextAdvice({
      ...base,
      chosen: { ...base.chosen, name: 'theirs:27b' },
      loaded: [loadedModel('small:2b', 2048), loadedModel('roomy:9b', 32_768)],
    })
    expect(advice).toEqual({ kind: 'use_other', model: 'roomy:9b', numCtx: 32_768 })
  })

  it('never picks an embedding model or the same model', () => {
    const advice = contextAdvice({
      ...base,
      chosen: { ...base.chosen, name: 'theirs:27b' },
      loaded: [loadedModel('embed:s', 65_536), loadedModel('theirs:27b', 4096)],
      isChat: (name) => name !== 'embed:s',
    })
    expect(advice.kind).not.toBe('use_other')
  })

  it('offers a reload at a larger context when SIRUS owns the model and it can hold more', () => {
    const advice = contextAdvice(base)
    expect(advice).toEqual({ kind: 'reload', model: 'mine:9b', numCtx: 16_384 })
  })

  it('does not offer a reload of another app’s model, and says so', () => {
    const advice = contextAdvice({
      ...base,
      chosen: { ...base.chosen, name: 'theirs:27b' },
    })
    expect(advice.kind).toBe('explain')
    if (advice.kind === 'explain') {
      expect(advice.message).toContain('theirs:27b')
      expect(advice.message).toContain('4,096')
      expect(advice.message).toMatch(/another app/)
    }
  })

  it('explains a model that was trained for too little, whoever loaded it', () => {
    const advice = contextAdvice({
      ...base,
      chosen: { ...base.chosen, numCtx: 4096, maxContext: 4096 },
    })
    expect(advice.kind).toBe('explain')
    if (advice.kind === 'explain') expect(advice.message).toMatch(/trained for only 4,096/)
  })

  it('caps the reload at what the model can hold', () => {
    const advice = contextAdvice({
      ...base,
      parts: { pinnedTokens: 20_000, history: [] as readonly ChatMessage[], text: 'hi' },
      chosen: { ...base.chosen, maxContext: 24_576 },
    })
    expect(advice).toEqual({ kind: 'reload', model: 'mine:9b', numCtx: 24_576 })
  })

  it('explains when no window the model can have would hold the turn', () => {
    const advice = contextAdvice({
      ...base,
      parts: { pinnedTokens: 30_000, history: [] as readonly ChatMessage[], text: 'hi' },
      chosen: { ...base.chosen, maxContext: 24_576 },
    })
    expect(advice.kind).toBe('explain')
  })
})

describe('tooSmallMessage', () => {
  it('names the model, its context and what the turn needs, and points to Suggested models', () => {
    const text = tooSmallMessage({ model: 'm:27b', have: 4096, needed: 12_000 })
    expect(text).toContain('m:27b')
    expect(text).toContain('4,096')
    expect(text).toContain('12,000')
    expect(text).toContain('Suggested models')
  })
})
