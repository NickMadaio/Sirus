#!/usr/bin/env node
// Dev loop for the small app: start the built core server, read its ready line, then run the
// Vite dev server with SIRUS_CORE_URL / SIRUS_CORE_TOKEN so its proxy talks to the real core.
// Build first with `pnpm build`. Ctrl-C stops both. The token is never printed.
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import process from 'node:process'
import { createInterface } from 'node:readline'
import { fileURLToPath, URL } from 'node:url'
import { clearTimeout, setTimeout } from 'node:timers'

const root = fileURLToPath(new URL('..', import.meta.url))
const serverBin = `${root}apps/server/dist/bin.js`
const vitePort = process.env.SIRUS_DEV_PORT ?? '5173'
const READY_TIMEOUT_MS = 30_000

if (!existsSync(serverBin)) {
  process.stderr.write('dev-app: apps/server is not built. Run `pnpm build` first.\n')
  process.exit(1)
}

const origins = [`http://localhost:${vitePort}`, `http://127.0.0.1:${vitePort}`]
const serverArgs = [serverBin, ...origins.flatMap((origin) => ['--dev-origin', origin])]
if (process.env.SIRUS_DATA_DIR) serverArgs.push('--data-dir', process.env.SIRUS_DATA_DIR)

const server = spawn(process.execPath, serverArgs, { stdio: ['ignore', 'pipe', 'inherit'] })
let vite
let stopping = false

function stop(code) {
  if (stopping) return
  stopping = true
  vite?.kill('SIGTERM')
  server.kill('SIGTERM')
  setTimeout(() => process.exit(code), 500).unref()
}

process.on('SIGINT', () => stop(0))
process.on('SIGTERM', () => stop(0))
server.on('exit', (code) => {
  if (!stopping) {
    process.stderr.write(`dev-app: the core server exited (${String(code)}).\n`)
    stop(1)
  }
})

function startVite({ port, token }) {
  const env = {
    ...process.env,
    SIRUS_CORE_URL: `http://127.0.0.1:${String(port)}`,
    SIRUS_CORE_TOKEN: token,
  }
  process.stdout.write(
    `dev-app: core on 127.0.0.1:${String(port)}; starting Vite on :${vitePort}\n`,
  )
  // --bypass-lock: a plain `vite` (mock core) may already be running for this project.
  vite = spawn(
    'pnpm',
    [
      '--filter',
      '@sirus/desktop',
      'exec',
      'vite',
      '--port',
      vitePort,
      '--strictPort',
      '--bypass-lock',
    ],
    { env, stdio: 'inherit', cwd: root },
  )
  vite.on('exit', (code) => {
    stop(code ?? 0)
  })
}

const timer = setTimeout(() => {
  process.stderr.write('dev-app: the core server did not become ready in time.\n')
  stop(1)
}, READY_TIMEOUT_MS)

const lines = createInterface({ input: server.stdout })
lines.once('line', (line) => {
  clearTimeout(timer)
  try {
    const ready = JSON.parse(line)
    if (ready.ready !== true) throw new Error('not a ready line')
    startVite(ready)
  } catch {
    process.stderr.write('dev-app: the core server printed something unexpected.\n')
    stop(1)
  }
})
