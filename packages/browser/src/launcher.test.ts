import { describe, expect, it } from 'vitest'
import { createCdpClient } from './cdp-client.js'
import { chromeArgs, spawnLauncher } from './launcher.js'

describe('chromeArgs', () => {
  const args = chromeArgs('/data/browser/profile')

  it('talks over a pipe, never a port, and keeps the profile where it was told', () => {
    expect(args).toContain('--remote-debugging-pipe')
    expect(args.some((a) => a.startsWith('--remote-debugging-port'))).toBe(false)
    expect(args).toContain('--user-data-dir=/data/browser/profile')
  })

  it('has no extensions or background services', () => {
    expect(args).toEqual(
      expect.arrayContaining([
        '--disable-extensions',
        '--disable-background-networking',
        '--headless',
      ]),
    )
  })
})

describe('spawnLauncher', () => {
  // A stand-in program (node itself) that echoes whatever arrives on fd 3 to fd 4, the way the
  // browser's debugging pipe is wired. No browser is involved.
  const ECHO = `const fs = require('node:fs');
    const out = fs.createWriteStream(null, { fd: 4 });
    fs.createReadStream(null, { fd: 3 }).on('data', (d) => out.write(d));`

  it('connects the pipes and reports when the process ends', async () => {
    const launched = spawnLauncher(process.execPath, ['-e', ECHO])
    const client = createCdpClient(launched.transport)
    const heard = new Promise<string>((resolve) => {
      launched.transport.onMessage(resolve)
    })
    launched.transport.send('{"hello":1}')
    expect(await heard).toBe('{"hello":1}')
    const closed = new Promise<void>((resolve) => {
      launched.transport.onClose(resolve)
    })
    launched.kill()
    launched.kill()
    await closed
    expect(client.closed).toBe(true)
  })

  it('reports a program that cannot start as a closed connection', async () => {
    const launched = spawnLauncher('/definitely/not/a/program', [])
    await new Promise<void>((resolve) => {
      launched.transport.onClose(resolve)
    })
    launched.kill()
  })
})
