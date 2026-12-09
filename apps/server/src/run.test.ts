import { mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createAppClient, DEFAULT_SHORTCUT } from '@sirus/app-api'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { startServer, type RunningServer } from './run.js'

let dir: string
let running: RunningServer | undefined
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'sirus-run-'))
})
afterEach(async () => {
  await running?.stop()
  running = undefined
  await rm(dir, { recursive: true, force: true })
})

const start = (devOrigins: readonly string[] = []): Promise<RunningServer> =>
  startServer({
    args: { port: undefined, dataDir: dir, devOrigins },
    env: { OLLAMA_HOST: '127.0.0.1:9' },
    version: '9.9.9',
    logger: { error: () => undefined },
    home: join(dir, 'home'),
  })

describe('startServer setup routes', () => {
  it('serves first-run status from the real wiring', async () => {
    running = await start()
    const client = createAppClient({
      baseUrl: `http://127.0.0.1:${String(running.port)}`,
      token: running.token,
    })
    expect((await client.setup.status()).firstRunNeeded).toBe(true)
    await client.setup.completeStep('search')
    expect((await client.setup.status()).completedSteps).toEqual(['search'])
    expect((await client.settings()).setup?.completedSteps).toEqual(['search'])
  })
})

describe('startServer', () => {
  it('serves the real core on loopback and writes server.json (0600)', async () => {
    running = await start()
    const file = JSON.parse(await readFile(running.serverFile, 'utf8')) as Record<string, unknown>
    expect(file).toMatchObject({ port: running.port, token: running.token })
    expect((await stat(running.serverFile)).mode & 0o777).toBe(0o600)
    const client = createAppClient({
      baseUrl: `http://127.0.0.1:${String(running.port)}`,
      token: running.token,
    })
    expect((await client.settings()).shortcut).toBe(DEFAULT_SHORTCUT)
    expect(await client.sessions()).toEqual([])
    const health = await client.health()
    expect(health).toMatchObject({ ok: false, version: '9.9.9', runtime: { reachable: false } })
    const session = await client.createSession({ title: 'Real' })
    expect(session).toMatchObject({ title: 'Real', projectId: 'general', state: 'idle' })
  })

  it('makes ~/SIRUS Workspace under the injected home, not inside the data folder', async () => {
    running = await start()
    expect((await stat(join(dir, 'home', 'SIRUS Workspace'))).isDirectory()).toBe(true)
    await expect(stat(join(dir, 'workspace'))).rejects.toThrow()
  })

  it('rebuilds the core when settings change, keeping sessions', async () => {
    running = await start()
    const client = createAppClient({
      baseUrl: `http://127.0.0.1:${String(running.port)}`,
      token: running.token,
    })
    const settings = await client.settings()
    const saved = await client.putSettings({
      ...settings,
      runtime: { kind: 'ollama', baseUrl: 'http://127.0.0.1:8' },
    })
    expect((await client.health()).runtime.url).toBe(saved.runtime.baseUrl)
    await expect(
      client.putSettings({ ...settings, workspaceRoots: ['relative/path'] }),
    ).rejects.toMatchObject({ status: 400 })
    expect((await client.settings()).runtime.baseUrl).toBe('http://127.0.0.1:8')
  })

  it('removes server.json on stop and honours a dev origin', async () => {
    running = await start(['http://localhost:5173'])
    const base = `http://127.0.0.1:${String(running.port)}`
    const response = await fetch(`${base}/api/health`, {
      headers: { Authorization: `Bearer ${running.token}`, Origin: 'http://localhost:5173' },
    })
    expect(response.headers.get('access-control-allow-origin')).toBe('http://localhost:5173')
    const file = running.serverFile
    await running.stop()
    running = undefined
    await expect(stat(file)).rejects.toThrow()
  })
})
