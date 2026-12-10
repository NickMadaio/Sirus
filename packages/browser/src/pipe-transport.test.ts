import { PassThrough } from 'node:stream'
import { describe, expect, it } from 'vitest'
import { createPipeTransport } from './pipe-transport.js'

function rig(maxChars?: number) {
  const input = new PassThrough()
  const output = new PassThrough()
  const transport = createPipeTransport(input, output, maxChars)
  const heard: string[] = []
  transport.onMessage((text) => heard.push(text))
  const flush = () => new Promise((resolve) => setImmediate(resolve))
  return { input, output, transport, heard, flush }
}

describe('createPipeTransport', () => {
  it('splits messages on NUL, across and within chunks', async () => {
    const { output, heard, flush } = rig()
    output.write('{"a":')
    output.write('1}\0{"b":2}\0{"c"')
    output.write(':3}\0')
    await flush()
    expect(heard).toEqual(['{"a":1}', '{"b":2}', '{"c":3}'])
  })

  it('scans only new text, so a long message arriving in many pieces stays cheap', async () => {
    const { output, heard, flush } = rig()
    const piece = 'x'.repeat(1_000)
    for (let i = 0; i < 2_000; i += 1) output.write(piece)
    output.write('\0')
    await flush()
    expect(heard).toHaveLength(1)
    expect(heard[0]).toHaveLength(2_000_000)
  })

  it('drops a message past the limit, up to its end, and reads the next one', async () => {
    const { output, heard, flush } = rig(10)
    output.write('0123456789')
    output.write('abcdef')
    output.write('gh\0{"ok":1}\0')
    await flush()
    expect(heard).toEqual(['{"ok":1}'])
  })

  it('writes NUL-ended messages and reports a close once', async () => {
    const { input, output, transport, flush } = rig()
    const written: string[] = []
    input.on('data', (chunk: Buffer) => written.push(chunk.toString()))
    let closes = 0
    transport.onClose(() => {
      closes += 1
    })
    transport.send('{"id":1}')
    await flush()
    expect(written.join('')).toBe('{"id":1}\0')
    output.emit('close')
    transport.close()
    transport.send('ignored')
    await flush()
    expect(closes).toBe(1)
    expect(written.join('')).toBe('{"id":1}\0')
  })
})
