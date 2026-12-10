import { describe, expect, it } from 'vitest'
import { createCdpClient } from './cdp-client.js'
import { chromeArgs, createSpawnLauncher, spawnLauncher } from './launcher.js'

describe('chromeArgs', () => {
  const args = chromeArgs('/data/browser/run-x', 41234)

  it('talks over a pipe, never a port, and keeps the profile where it was told', () => {
    expect(args).toContain('--remote-debugging-pipe')
    expect(args.some((a) => a.startsWith('--remote-debugging-port'))).toBe(false)
    expect(args).toContain('--user-data-dir=/data/browser/run-x')
  })

  it('sends everything, loopback included, through SIRUS proxy', () => {
    expect(args).toContain('--proxy-server=http://127.0.0.1:41234')
    expect(args).toContain('--proxy-bypass-list=<-loopback>')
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
    expect(launched.pid).toBeGreaterThan(0)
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

  it('kills a process that ignores SIGTERM once the grace period is over', async () => {
    const STUBBORN = `process.on('SIGTERM', () => {});
      require('node:fs').createReadStream(null, { fd: 3 }).on('data', () => {});
      setInterval(() => {}, 1000);`
    const launched = createSpawnLauncher(150)(process.execPath, ['-e', STUBBORN])
    const exited = new Promise<void>((resolve) => {
      launched.transport.onClose(resolve)
    })
    await new Promise((resolve) => setTimeout(resolve, 200))
    const started = Date.now()
    launched.kill()
    await exited
    expect(Date.now() - started).toBeGreaterThanOrEqual(100)
  })

  it('reports a program that cannot start as a closed connection', async () => {
    const launched = spawnLauncher('/definitely/not/a/program', [])
    await new Promise<void>((resolve) => {
      launched.transport.onClose(resolve)
    })
    launched.kill()
  })
})
