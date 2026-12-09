#!/usr/bin/env node
import { readFileSync } from 'node:fs'
import { parseArgs, USAGE } from './args.js'
import { stderrLogger } from './logger.js'
import { runMcpServer } from './run.js'

function readVersion(): string {
  try {
    const url = new URL('../package.json', import.meta.url)
    return (JSON.parse(readFileSync(url, 'utf8')) as { version?: string }).version ?? '0.0.0'
  } catch {
    return '0.0.0'
  }
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2))
  if (args.help) {
    process.stderr.write(USAGE)
    return
  }
  let stopping = false
  const holder: { running?: Awaited<ReturnType<typeof runMcpServer>> } = {}
  const shutdown = (code: number): void => {
    if (stopping) return
    stopping = true
    const stop = holder.running?.stop() ?? Promise.resolve()
    stop.then(
      () => process.exit(code),
      () => process.exit(1),
    )
  }
  holder.running = await runMcpServer({
    dataDir: args.dataDir,
    floors: args.floors,
    env: process.env,
    version: readVersion(),
    logger: stderrLogger,
    onClosed: () => {
      shutdown(0)
    },
  })
  process.on('SIGINT', () => {
    shutdown(0)
  })
  process.on('SIGTERM', () => {
    shutdown(0)
  })
}

main().catch((error: unknown) => {
  stderrLogger.error(error instanceof Error ? error.message : String(error))
  process.exit(1)
})
