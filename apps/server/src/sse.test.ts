import { EventEmitter } from 'node:events'
import type { ServerResponse } from 'node:http'
import type { SessionSummary } from '@sirus/app-api'
import { describe, expect, it, vi } from 'vitest'
import { MAX_QUEUED_BYTES, openSse } from './sse.js'

/** A response whose socket is full: every write says "wait for drain". */
function stuckResponse() {
  const emitter = new EventEmitter()
  const write = vi.fn(() => false)
  const destroy = vi.fn(() => {
    emitter.emit('close')
  })
  const response = Object.assign(emitter, {
    writeHead: vi.fn(),
    write,
    destroy,
    end: vi.fn(),
  }) as unknown as ServerResponse
  return { response, write, destroy }
}

const bigSession = (chars: number): SessionSummary =>
  ({ id: 's', title: 'x'.repeat(chars), state: 'idle' }) as unknown as SessionSummary

describe('openSse backpressure', () => {
  it('caps queued bytes at 8 MB by default', () => {
    expect(MAX_QUEUED_BYTES).toBe(8 * 1024 * 1024)
  })

  it('drops a stuck client once its queue passes the byte cap, even with few frames', () => {
    const { response, destroy } = stuckResponse()
    const onClose = vi.fn()
    const connection = openSse(response, {}, 60_000, onClose, { maxQueuedBytes: 10_000 })
    // The first write ("connected") reports a full socket, so everything after it queues.
    connection.session(bigSession(4_000)) // queued: 4 KB
    connection.session(bigSession(4_000)) // queued: 8 KB
    expect(destroy).not.toHaveBeenCalled()
    connection.session(bigSession(4_000)) // 12 KB queued, over the cap
    expect(destroy).toHaveBeenCalledOnce()
    expect(onClose).toHaveBeenCalledOnce()
    connection.session(bigSession(10)) // ignored after the drop
    expect(destroy).toHaveBeenCalledOnce()
  })

  it('keeps a client that keeps up, however many bytes pass through in total', () => {
    const emitter = new EventEmitter()
    const destroy = vi.fn()
    const response = Object.assign(emitter, {
      writeHead: vi.fn(),
      write: vi.fn(() => true),
      destroy,
      end: vi.fn(),
    }) as unknown as ServerResponse
    const connection = openSse(response, {}, 60_000, vi.fn(), { maxQueuedBytes: 10_000 })
    for (let i = 0; i < 20; i += 1) connection.session(bigSession(4_000))
    expect(destroy).not.toHaveBeenCalled()
  })

  it('still drops by frame count', () => {
    const { response, destroy } = stuckResponse()
    const connection = openSse(response, {}, 60_000, vi.fn(), { maxFrames: 3 })
    for (let i = 0; i < 6; i += 1) connection.session(bigSession(1))
    expect(destroy).toHaveBeenCalledOnce()
  })
})
