import { PassThrough } from 'node:stream'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { createCdpClient } from './cdp-client.js'
import { parseCdpMessage } from './cdp-schemas.js'
import { createFakeBrowser } from './fake-cdp.js'
import { createPipeTransport } from './pipe-transport.js'

afterEach(() => {
  vi.useRealTimers()
})

describe('parseCdpMessage', () => {
  it('tells replies from events and drops anything else', () => {
    expect(parseCdpMessage('{"id":1,"result":{}}')?.kind).toBe('response')
    expect(parseCdpMessage('{"method":"Page.loadEventFired","params":{}}')?.kind).toBe('event')
    expect(parseCdpMessage('not json')).toBeUndefined()
    expect(parseCdpMessage('{"nothing":true}')).toBeUndefined()
  })
})

describe('createCdpClient', () => {
  it('sends commands with a session and resolves their results', async () => {
    const fake = createFakeBrowser()
    fake.handle('Runtime.evaluate', (params) => ({ echoed: params.expression }))
    const client = createCdpClient(fake.transport)
    const result = await client.send('Runtime.evaluate', { expression: '1' }, { sessionId: 's1' })
    expect(result).toEqual({ echoed: '1' })
    expect(fake.sent[0]).toMatchObject({ method: 'Runtime.evaluate', sessionId: 's1' })
  })

  it('turns a protocol error into a rejection', async () => {
    const fake = createFakeBrowser()
    fake.handle('Page.navigate', () => {
      throw new Error('no such page')
    })
    const client = createCdpClient(fake.transport)
    await expect(client.send('Page.navigate')).rejects.toThrow(
      /refused Page.navigate: no such page/,
    )
  })

  it('checks results against a schema', async () => {
    const fake = createFakeBrowser()
    fake.handle('Target.x', { id: 'a' })
    const client = createCdpClient(fake.transport)
    await expect(client.sendParsed(z.object({ id: z.string() }), 'Target.x')).resolves.toEqual({
      id: 'a',
    })
    await expect(client.sendParsed(z.object({ id: z.number() }), 'Target.x')).rejects.toThrow(
      /unexpected reply/,
    )
  })

  it('delivers events to listeners until they stop', () => {
    const fake = createFakeBrowser()
    const client = createCdpClient(fake.transport)
    const seen: unknown[] = []
    const stop = client.on('Page.loadEventFired', (params, session) => seen.push([params, session]))
    fake.emit('Page.loadEventFired', { t: 1 }, 's')
    stop()
    fake.emit('Page.loadEventFired', { t: 2 })
    expect(seen).toEqual([[{ t: 1 }, 's']])
  })

  it('times out a silent command and ignores unknown replies', async () => {
    vi.useFakeTimers()
    const fake = createFakeBrowser()
    fake.silence('Slow')
    const client = createCdpClient(fake.transport)
    const pending = expect(client.send('Slow', {}, { timeoutMs: 100 })).rejects.toThrow(/in time/)
    fake.raw('{"id":999,"result":{}}')
    await vi.advanceTimersByTimeAsync(150)
    await pending
  })

  it('cancels a command when the signal aborts, and refuses one already aborted', async () => {
    const fake = createFakeBrowser()
    fake.silence('Slow')
    const client = createCdpClient(fake.transport)
    const controller = new AbortController()
    const pending = expect(client.send('Slow', {}, { signal: controller.signal })).rejects.toThrow(
      /Cancelled/,
    )
    controller.abort()
    await pending
    await expect(client.send('Slow', {}, { signal: controller.signal })).rejects.toThrow(
      /Cancelled/,
    )
  })

  it('fails pending commands when the browser closes and refuses later ones', async () => {
    const fake = createFakeBrowser()
    fake.silence('Slow')
    const client = createCdpClient(fake.transport)
    const pending = expect(client.send('Slow')).rejects.toThrow(/closed/)
    fake.closeFromBrowser()
    await pending
    expect(client.closed).toBe(true)
    await expect(client.send('Again')).rejects.toThrow(/not running/)
  })

  it('closes the transport once', () => {
    const fake = createFakeBrowser()
    const client = createCdpClient(fake.transport)
    client.close()
    client.close()
    expect(fake.closed()).toBe(true)
  })
})

describe('createPipeTransport', () => {
  it('splits NUL-terminated messages across chunks and writes them NUL-terminated', () => {
    const toBrowser = new PassThrough()
    const fromBrowser = new PassThrough()
    const transport = createPipeTransport(toBrowser, fromBrowser)
    const got: string[] = []
    transport.onMessage((text) => got.push(text))
    fromBrowser.write('{"a":1}\0{"b"')
    fromBrowser.write(':2}\0')
    expect(got).toEqual(['{"a":1}', '{"b":2}'])
    transport.send('{"id":1}')
    expect((toBrowser.read() as Buffer | null)?.toString()).toBe('{"id":1}\0')
  })

  it('reports a closed pipe once, stops writing and ends the input on close', () => {
    const toBrowser = new PassThrough()
    const fromBrowser = new PassThrough()
    const transport = createPipeTransport(toBrowser, fromBrowser)
    let closes = 0
    transport.onClose(() => {
      closes += 1
    })
    fromBrowser.destroy()
    transport.close()
    transport.send('late')
    expect(closes).toBe(1)
    expect(toBrowser.writableEnded).toBe(true)
  })
})
