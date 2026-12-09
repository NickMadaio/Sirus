import { checkTurnStream } from '@sirus/contracts'
import { describe, expect, it } from 'vitest'
import { browserScript } from './browser-script.js'
import { createMockCore, pickScript } from './mock-core.js'

const flush = async (times = 60): Promise<void> => {
  for (let i = 0; i < times; i += 1) await new Promise((resolve) => setTimeout(resolve, 0))
}

describe('the browser research script', () => {
  it('is picked when the question is about browsing, but not over an explicit skill', () => {
    expect(pickScript({ text: 'check the release notes in the browser' })).toBe(browserScript)
    expect(pickScript({ text: 'open it in the browser', skill: 'code' })).not.toBe(browserScript)
  })

  it('searches through the browser, opens a page and reads it, in a valid stream', async () => {
    const core = createMockCore({ speed: Infinity, empty: true })
    const session = await core.createSession()
    await core.startTurn(session.id, { text: 'use the browser to find the release notes' })
    await flush()
    const { events, session: after } = await core.session(session.id)
    expect(after.state).toBe('done')
    expect(events.flatMap((e) => (e.type === 'tool.call' ? [e.name] : []))).toEqual([
      'web_search',
      'browser_open',
      'browser_read',
    ])
    const search = events.find((e) => e.type === 'tool.result' && e.source !== undefined)
    expect(search?.type === 'tool.result' && search.source).toBe('browser')
    expect(checkTurnStream(events as never)).toEqual([])
  })
})
