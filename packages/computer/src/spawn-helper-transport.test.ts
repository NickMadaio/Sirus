import { describe, expect, it } from 'vitest'
import { createHelperClient } from './helper-client.js'
import { MAX_HELPER_LINE_BYTES } from './helper-protocol.js'
import { spawnHelperTransport } from './spawn-helper-transport.js'

// A tiny stand-in "helper": a node script that answers ping and exits on "quit".
const FAKE_HELPER = `
const rl = require('node:readline').createInterface({ input: process.stdin })
rl.on('line', (line) => {
  const { id, method } = JSON.parse(line)
  if (method === 'ping') process.stdout.write(JSON.stringify({ id, result: { pong: true } }) + '\\n')
  else process.exit(3)
})
`

describe('spawnHelperTransport', () => {
  it('talks JSON lines to a child process and reports its exit', async () => {
    const transport = spawnHelperTransport(process.execPath, ['-e', FAKE_HELPER])
    const client = createHelperClient({ transport, timeoutMs: 5000 })
    await expect(client.call('ping', {})).resolves.toEqual({ pong: true })
    const pending = client.call('frontmost', {})
    await expect(pending).rejects.toMatchObject({ kind: 'closed' })
    expect(client.closed).toBe(true)
    expect(() => {
      transport.send('{}')
    }).toThrow('not running')
  })

  it('reports a missing binary as a closed channel', async () => {
    const transport = spawnHelperTransport('/nonexistent/sirus-helper-for-tests')
    const reason = await new Promise<Error | undefined>((resolve) => {
      transport.onClose(resolve)
    })
    expect(reason?.message).toMatch(/ENOENT/)
    transport.close()
  })

  it('close() stops the child', async () => {
    const transport = spawnHelperTransport(process.execPath, ['-e', FAKE_HELPER])
    const closed = new Promise<void>((resolve) => {
      transport.onClose(() => {
        resolve()
      })
    })
    transport.close()
    await closed
    expect(true).toBe(true)
  })
})

describe('spawnHelperTransport: robustness', () => {
  it('delivers a reply written just before the helper exits', async () => {
    const script = `
const rl = require('node:readline').createInterface({ input: process.stdin })
rl.on('line', (line) => {
  const { id } = JSON.parse(line)
  const pad = 'x'.repeat(300000)
  process.stdout.write(JSON.stringify({ id, result: { pong: true, pad } }) + '\\n', () => process.exit(0))
})
`
    const transport = spawnHelperTransport(process.execPath, ['-e', script])
    const lines: string[] = []
    transport.onLine((line) => lines.push(line))
    const closed = new Promise<void>((resolve) => {
      transport.onClose(() => {
        resolve()
      })
    })
    transport.send(JSON.stringify({ id: 1, method: 'ping', params: {} }))
    await closed
    expect(lines).toHaveLength(1)
    expect(lines[0]?.length).toBeGreaterThan(300_000)
  })

  it('ends the channel and stops the child when a line is over the cap', async () => {
    const script = `
process.stdout.write('x'.repeat(${String(MAX_HELPER_LINE_BYTES + 10)}))
setInterval(() => {}, 1000)
`
    const transport = spawnHelperTransport(process.execPath, ['-e', script])
    const lines: string[] = []
    transport.onLine((line) => lines.push(line))
    const reason = await new Promise<Error | undefined>((resolve) => {
      transport.onClose(resolve)
    })
    expect(reason?.message).toMatch(/too large/)
    expect(lines).toEqual([])
  })
})

describe('spawnHelperTransport: stubborn child', () => {
  it('kills a child that ignores SIGTERM', async () => {
    const script = `process.on('SIGTERM', () => {}); process.stdout.write('up\\n'); setInterval(() => {}, 1000)`
    const transport = spawnHelperTransport(process.execPath, ['-e', script], { killAfterMs: 100 })
    await new Promise<void>((resolve) => {
      transport.onLine(() => {
        resolve()
      })
    })
    const closed = new Promise<Error | undefined>((resolve) => {
      transport.onClose(resolve)
    })
    transport.close()
    expect((await closed)?.message).toMatch(/SIGKILL/)
  })
})
