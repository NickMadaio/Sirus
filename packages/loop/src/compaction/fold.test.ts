import type { ChatMessage } from '@sirus/contracts'
import { describe, expect, it } from 'vitest'
import { breadcrumbMessage } from './breadcrumb.js'
import { planFold } from './fold.js'

const NONCE = 'n0nce42'

function chat(turns: number, first?: ChatMessage): readonly ChatMessage[] {
  return Array.from({ length: turns }, (_, i): readonly ChatMessage[] => [
    i === 0 && first !== undefined ? first : { role: 'user', content: `question ${String(i + 1)}` },
    { role: 'assistant', content: `answer ${String(i + 1)}` },
  ]).flat()
}

describe('planFold keeps the first message whole', () => {
  it("carries the first message's images into the plan", () => {
    const first: ChatMessage = { role: 'user', content: 'look at this', images: ['aW1n'] }
    const plan = planFold(chat(10, first), 10, 2, NONCE)
    expect(plan?.head).toBe('look at this')
    expect(plan?.headImages).toEqual(['aW1n'])
  })

  it('keeps those images across a second fold, from the breadcrumb message', () => {
    const crumb = breadcrumbMessage(
      { sessionId: 's1', from: 1, to: 8, summary: 'earlier things', head: 'look at this' },
      NONCE,
    )
    const withImages: ChatMessage = { role: 'user', content: crumb.content, images: ['aW1n'] }
    const history: readonly ChatMessage[] = [withImages, ...chat(6).slice(4)]
    const plan = planFold(history, 12, 1, NONCE)
    expect(plan?.headImages).toEqual(['aW1n'])
  })

  it('has no images when the first message had none', () => {
    expect(planFold(chat(10), 10, 2, NONCE)?.headImages).toBeUndefined()
  })
})
