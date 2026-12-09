/* eslint-disable @typescript-eslint/no-non-null-assertion -- the tests index lists they just built */
import type { AppClient } from '@sirus/app-api'
import type { TurnEvent } from '@sirus/contracts'
import { describe, expect, it } from 'vitest'
import { createMockCore } from '../mock/mock-core.js'
import { MODEL, stamp } from '../testing/events.js'
import { createStore } from './store.js'

type OnTurn = Parameters<AppClient['stream']>[0]

/** A store on the mock core, with the frame under the test's control. */
async function setup() {
  let onTurn: OnTurn | undefined
  let frame: (() => void) | undefined
  let closed = false
  const core = createMockCore({ speed: Infinity })
  const store = createStore(
    {
      ...core,
      stream: (turn) => {
        onTurn = turn
        return () => {
          closed = true
        }
      },
    },
    {
      schedule: (run) => {
        frame = run
        return () => {
          frame = undefined
        }
      },
    },
  )
  const close = store.connect()
  await store.openSession('s_seed_2')
  const send = (event: TurnEvent): void => {
    onTurn?.({ sessionId: 's_seed_2', event: event as never })
  }
  const draft = (): string | undefined => store.threads.value.get('s_seed_2')?.at(-1)?.draft
  return {
    store,
    onTurn: () => onTurn,
    send,
    draft,
    close,
    runFrame: () => frame?.(),
    hasFrame: () => frame !== undefined,
    closed: () => closed,
  }
}

const live = (id: string) =>
  stamp(id, [
    { type: 'turn.started', mode: 'chat', model: MODEL, text: 'hi' },
    { type: 'answer.delta', text: 'Hel', reset: true },
    { type: 'answer.delta', text: 'lo' },
    { type: 'answer.delta', text: ' there' },
    { type: 'tool.call', callId: 'c1', name: 'get_time', label: 'Checking the time', args: {} },
  ])

describe('store: streamed words', () => {
  it('draws a burst of deltas once per frame', async () => {
    const { send, draft, runFrame, hasFrame } = await setup()
    const [started, one, two, three] = live('turn_live')
    send(started!)
    send(one!)
    send(two!)
    send(three!)
    expect(draft()).toBe('')
    expect(hasFrame()).toBe(true)
    runFrame()
    expect(draft()).toBe('Hello there')
    expect(hasFrame()).toBe(false)
  })

  it('draws waiting words before the event that follows them', async () => {
    const { store, send, draft } = await setup()
    for (const event of live('turn_live')) send(event)
    // The tool call cleared the draft, and it is already on the card list: nothing waited a frame.
    expect(draft()).toBe('')
    const card = store.threads.value.get('s_seed_2')?.at(-1)?.timeline.at(-1)
    expect(card).toMatchObject({ kind: 'tool', label: 'Checking the time' })
  })

  it('does not merge words of another turn into waiting ones', async () => {
    const { send, draft, runFrame } = await setup()
    const first = live('turn_a')
    send(first[0]!)
    send(first[1]!)
    const second = stamp('turn_b', [
      { type: 'turn.started', mode: 'chat', model: MODEL, text: 'again' },
      { type: 'answer.delta', text: 'B', reset: true },
    ])
    send(second[0]!)
    send(second[1]!)
    runFrame()
    expect(draft()).toBe('B')
  })

  it('draws what is waiting when the stream is closed', async () => {
    const { send, draft, close, closed } = await setup()
    const events = live('turn_live')
    send(events[0]!)
    send(events[1]!)
    close()
    expect(draft()).toBe('Hel')
    expect(closed()).toBe(true)
  })

  it('ignores deltas for a session that is not loaded', async () => {
    const { store, onTurn, runFrame } = await setup()
    const before = store.threads.value
    const [delta] = stamp('turn_x', [{ type: 'answer.delta', text: 'x', reset: true }])
    onTurn()?.({ sessionId: 'unloaded', event: delta as never })
    runFrame()
    expect(store.threads.value).toBe(before)
  })
})
