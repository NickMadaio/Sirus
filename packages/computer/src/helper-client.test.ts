import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createFakeTransport, reply } from './__fixtures__/fake-transport.js'
import { HelperError, createHelperClient } from './helper-client.js'
import { HELPER_METHOD_NAMES, HELPER_METHODS } from './helper-protocol.js'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

function setup(timeoutMs = 1000) {
  const transport = createFakeTransport()
  const client = createHelperClient({ transport, timeoutMs })
  return { transport, client }
}

describe('helper client', () => {
  it('sends a request line and resolves with the validated result', async () => {
    const { transport, client } = setup()
    const pending = client.call('frontmost', {})
    expect(JSON.parse(transport.sent[0] ?? '')).toEqual({ id: 1, method: 'frontmost', params: {} })
    reply(transport, 1, { result: { name: 'Mail', bundleId: 'com.apple.mail', pid: 7, extra: 1 } })
    await expect(pending).resolves.toEqual({ name: 'Mail', bundleId: 'com.apple.mail', pid: 7 })
  })

  it('matches replies to requests by id, out of order', async () => {
    const { transport, client } = setup()
    const a = client.call('ping', {})
    const b = client.call('clipboard_get', {})
    reply(transport, 2, { result: { text: null } })
    reply(transport, 1, { result: { pong: true } })
    await expect(a).resolves.toEqual({ pong: true })
    await expect(b).resolves.toEqual({ text: null })
  })

  it('maps helper errors to typed errors', async () => {
    const { transport, client } = setup()
    const cases: [string, string][] = [
      ['ax_not_trusted', 'policy_denied'],
      ['unknown_method', 'unsupported'],
      ['bad_params', 'validation'],
      ['boom', 'tool_failed'],
    ]
    for (const [index, [helperCode, code]] of cases.entries()) {
      const pending = client.call('ping', {})
      reply(transport, index + 1, { error: { code: helperCode, message: 'no' } })
      const error = await pending.catch((e: unknown) => e)
      expect(error).toBeInstanceOf(HelperError)
      expect(error).toMatchObject({ kind: 'remote', helperCode, code })
    }
  })

  it('rejects a reply that does not match the method schema', async () => {
    const { transport, client } = setup()
    const pending = client.call('ping', {})
    reply(transport, 1, { result: { pong: false } })
    await expect(pending).rejects.toMatchObject({ kind: 'protocol', code: 'validation' })
  })

  it('rejects invalid params without sending anything', async () => {
    const { transport, client } = setup()
    await expect(client.call('clipboard_set', {} as never)).rejects.toMatchObject({
      kind: 'protocol',
      helperCode: 'bad_params',
    })
    expect(transport.sent).toHaveLength(0)
  })

  it('times out per request and ignores a late reply', async () => {
    const { transport, client } = setup()
    const slow = client.call('ping', {}, { timeoutMs: 50 })
    const assertion = expect(slow).rejects.toMatchObject({ kind: 'timeout', code: 'timeout' })
    await vi.advanceTimersByTimeAsync(60)
    await assertion
    expect(() => {
      reply(transport, 1, { result: { pong: true } })
    }).not.toThrow()
  })

  it('ignores garbage, unknown ids and null ids', async () => {
    const { transport, client } = setup()
    const pending = client.call('ping', {})
    transport.emit('not json')
    transport.emit('{"id":null,"error":{"code":"bad_request","message":"x"}}')
    transport.emit('{"id":99,"result":{}}')
    transport.emit('{"id":"1"}')
    reply(transport, 1, { result: { pong: true } })
    await expect(pending).resolves.toEqual({ pong: true })
  })

  it('rejects everything pending when the helper exits, and every later call', async () => {
    const { transport, client } = setup()
    const a = client.call('ping', {})
    const b = client.call('frontmost', {})
    transport.end(new Error('segfault'))
    await expect(a).rejects.toMatchObject({ kind: 'closed' })
    await expect(b).rejects.toThrow('segfault')
    expect(client.closed).toBe(true)
    await expect(client.call('ping', {})).rejects.toMatchObject({ kind: 'closed' })
  })

  it('reports a default reason when the helper ends without one', async () => {
    const { transport, client } = setup()
    const a = client.call('ping', {})
    transport.end()
    await expect(a).rejects.toThrow('the helper exited')
  })

  it('rejects when the transport cannot send', async () => {
    const transport = createFakeTransport({ failSend: true })
    const client = createHelperClient({ transport })
    await expect(client.call('ping', {})).rejects.toMatchObject({ kind: 'closed' })
  })

  it('close() rejects pending calls and closes the transport once', async () => {
    const { transport, client } = setup()
    const a = client.call('ping', {})
    client.close()
    client.close()
    await expect(a).rejects.toMatchObject({ kind: 'closed' })
    expect(transport.closed).toBe(true)
    await expect(client.call('ping', {})).rejects.toThrow('closed')
  })

  it('uses the default timeout when none is given', async () => {
    const transport = createFakeTransport()
    const client = createHelperClient({ transport })
    const pending = client.call('ping', {})
    const assertion = expect(pending).rejects.toMatchObject({ kind: 'timeout' })
    await vi.advanceTimersByTimeAsync(10_001)
    await assertion
  })
})

describe('helper protocol', () => {
  it('has a schema pair for every method', () => {
    expect(HELPER_METHOD_NAMES).toEqual(
      expect.arrayContaining([
        'ping',
        'frontmost',
        'window_title',
        'snapshot',
        'permissions',
        'clipboard_get',
        'clipboard_set',
        'act',
        'open_app',
        'open_url',
        'ocr',
        'capture',
      ]),
    )
  })

  it('validates act params per kind', () => {
    const { params } = HELPER_METHODS.act
    expect(params.safeParse({ kind: 'click', n: 3 }).success).toBe(true)
    expect(params.safeParse({ kind: 'type', n: 3, text: 'hi' }).success).toBe(true)
    expect(params.safeParse({ kind: 'type', n: 3 }).success).toBe(false)
    expect(params.safeParse({ kind: 'key', key: 'cmd+v' }).success).toBe(true)
    expect(params.safeParse({ kind: 'focus' }).success).toBe(false)
    expect(params.safeParse({ kind: 'drag' }).success).toBe(false)
  })

  it('accepts a real snapshot shape from the spike helper', () => {
    const result = HELPER_METHODS.snapshot.result.parse({
      pid: 1,
      nodeCount: 1,
      actionable: 1,
      visited: 10,
      truncated: false,
      elapsedMs: 5,
      nodes: [{ role: 'AXButton', frame: [0, 0, 10, 10], depth: 2, n: 1, title: 'Send' }],
    })
    expect(result.nodes[0]?.title).toBe('Send')
  })
})
