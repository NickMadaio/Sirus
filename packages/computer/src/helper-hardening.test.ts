import { afterEach, describe, expect, it, vi } from 'vitest'
import { createFakeTransport, reply } from './__fixtures__/fake-transport.js'
import { createHelperClient, HelperError } from './helper-client.js'
import {
  HELPER_METHODS,
  MAX_HELPER_LINE_BYTES,
  MAX_PNG_BASE64_CHARS,
  MAX_REPLY_ITEMS,
  SnapshotNodeSchema,
} from './helper-protocol.js'

afterEach(() => {
  vi.restoreAllMocks()
})

describe('helper client: cancellation and timers', () => {
  it('rejects a pending call when its signal aborts, and ignores a late reply', async () => {
    const transport = createFakeTransport()
    const client = createHelperClient({ transport, timeoutMs: 5000 })
    const controller = new AbortController()
    const pending = client.call('ping', {}, { signal: controller.signal })
    controller.abort()
    await expect(pending).rejects.toMatchObject({ kind: 'aborted', code: 'cancelled' })
    reply(transport, 1, { result: { pong: true } })
  })

  it('rejects at once, without sending, when the signal is already aborted', async () => {
    const transport = createFakeTransport()
    const client = createHelperClient({ transport })
    const controller = new AbortController()
    controller.abort()
    await expect(client.call('ping', {}, { signal: controller.signal })).rejects.toBeInstanceOf(
      HelperError,
    )
    expect(transport.sent).toEqual([])
  })

  it('removes the abort listener once the call is answered', async () => {
    const transport = createFakeTransport()
    const client = createHelperClient({ transport })
    const controller = new AbortController()
    const remove = vi.spyOn(controller.signal, 'removeEventListener')
    const pending = client.call('ping', {}, { signal: controller.signal })
    reply(transport, 1, { result: { pong: true } })
    await pending
    expect(remove).toHaveBeenCalled()
  })

  it('does not let a pending call keep the process alive', () => {
    const spy = vi.spyOn(globalThis, 'setTimeout')
    const client = createHelperClient({ transport: createFakeTransport(), timeoutMs: 60_000 })
    void client.call('ping', {}).catch(() => undefined)
    const timer = spy.mock.results[0]?.value as NodeJS.Timeout
    expect(timer.hasRef()).toBe(false)
    client.close()
  })

  it('maps stale_node to a validation error', () => {
    expect(new HelperError('remote', 'act', 'x', 'stale_node').code).toBe('validation')
  })
})

describe('helper client: oversize replies', () => {
  it('fails every pending call and closes when a line is over the cap', async () => {
    const transport = createFakeTransport()
    const client = createHelperClient({ transport })
    const pending = client.call('ping', {})
    transport.emit('x'.repeat(MAX_HELPER_LINE_BYTES + 1))
    await expect(pending).rejects.toMatchObject({ kind: 'protocol' })
    expect(transport.closed).toBe(true)
    expect(client.closed).toBe(true)
  })
})

describe('protocol caps and shapes', () => {
  const node = { role: 'AXButton', frame: [0, 0, 1, 1], depth: 0 }
  const snapshot = (nodes: unknown[]) => ({
    pid: 1,
    nodes,
    nodeCount: nodes.length,
    actionable: 0,
    visited: 0,
    truncated: false,
    elapsedMs: 1,
  })

  it('caps nodes, boxes and image size', () => {
    const ok = HELPER_METHODS.snapshot.result.safeParse(snapshot(Array(MAX_REPLY_ITEMS).fill(node)))
    expect(ok.success).toBe(true)
    const tooMany = snapshot(Array(MAX_REPLY_ITEMS + 1).fill(node))
    expect(HELPER_METHODS.snapshot.result.safeParse(tooMany).success).toBe(false)
    const box = { text: 'a', frame: [0, 0, 1, 1], confidence: 1 }
    expect(
      HELPER_METHODS.ocr.result.safeParse({ pid: 1, boxes: Array(MAX_REPLY_ITEMS + 1).fill(box) })
        .success,
    ).toBe(false)
    const png = (n: number) => ({ pid: 1, pngBase64: 'A'.repeat(n), width: 1, height: 1 })
    expect(HELPER_METHODS.capture.result.safeParse(png(MAX_PNG_BASE64_CHARS)).success).toBe(true)
    expect(HELPER_METHODS.capture.result.safeParse(png(MAX_PNG_BASE64_CHARS + 1)).success).toBe(
      false,
    )
  })

  it('requires a pid on ocr and capture, and returns it', () => {
    expect(HELPER_METHODS.ocr.params.safeParse({}).success).toBe(false)
    expect(HELPER_METHODS.ocr.params.safeParse({ pid: 4, region: [0, 0, 1, 1] }).success).toBe(true)
    expect(HELPER_METHODS.capture.params.safeParse({ window: true }).success).toBe(false)
    expect(HELPER_METHODS.capture.params.safeParse({ pid: 4, window: true }).success).toBe(true)
    expect(HELPER_METHODS.ocr.result.safeParse({ boxes: [] }).success).toBe(false)
    expect(HELPER_METHODS.snapshot.params.safeParse({ pid: 4 }).success).toBe(true)
  })

  it('carries child text, role description and subrole on snapshot nodes', () => {
    const parsed = SnapshotNodeSchema.parse({
      ...node,
      text: 'Send',
      roleDescription: 'button',
      subrole: 'AXSecureTextField',
    })
    expect(parsed).toMatchObject({ text: 'Send', roleDescription: 'button' })
  })

  it('permissions takes an optional prompt flag and returns responsiblePid', () => {
    expect(HELPER_METHODS.permissions.params.safeParse({}).success).toBe(true)
    expect(HELPER_METHODS.permissions.params.safeParse({ prompt: true }).success).toBe(true)
    expect(HELPER_METHODS.permissions.params.safeParse({ prompt: 'x' }).success).toBe(false)
    const result = HELPER_METHODS.permissions.result.parse({
      accessibility: true,
      screenRecording: true,
      responsiblePid: 12,
    })
    expect(result.responsiblePid).toBe(12)
  })

  it('a click needs n or at', () => {
    const { params } = HELPER_METHODS.act
    expect(params.safeParse({ kind: 'click' }).success).toBe(false)
    expect(params.safeParse({ kind: 'click', n: 1 }).success).toBe(true)
    expect(params.safeParse({ kind: 'click', at: [1, 2] }).success).toBe(true)
  })
})
