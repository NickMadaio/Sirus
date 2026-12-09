import { describe, expect, it } from 'vitest'
import { createHelperClient } from './helper-client.js'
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
