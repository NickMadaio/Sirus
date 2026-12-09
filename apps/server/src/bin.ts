#!/usr/bin/env node
import { readFileSync } from 'node:fs'
import { parseArgs } from './args.js'
import { startServer } from './run.js'

// Set by the sidecar bundler (apps/desktop/scripts/build-sidecar.mjs); absent when run from dist/.
declare const __SIRUS_SERVER_VERSION__: string | undefined

function readVersion(): string {
  if (typeof __SIRUS_SERVER_VERSION__ === 'string') return __SIRUS_SERVER_VERSION__
  try {
    const url = new URL('../package.json', import.meta.url)
    return (JSON.parse(readFileSync(url, 'utf8')) as { version?: string }).version ?? '0.0.0'
  } catch {
    return '0.0.0'
  }
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2), process.env)
  const running = await startServer({
    args,
    env: process.env,
    version: readVersion(),
    logger: {
      error: (message) => {
        process.stderr.write(`sirus-server: ${message}\n`)
      },
    },
  })
  let stopping = false
  const stop = (): void => {
    if (stopping) return
    stopping = true
    running.stop().then(
      () => process.exit(0),
      () => process.exit(1),
    )
  }
  process.on('SIGINT', stop)
  process.on('SIGTERM', stop)
  // The one line a supervisor reads. The token is printed nowhere else.
  process.stdout.write(
    `${JSON.stringify({ ready: true, port: running.port, token: running.token })}\n`,
  )
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error)
  process.stderr.write(`sirus-server: ${message}\n`)
  process.exit(1)
})
