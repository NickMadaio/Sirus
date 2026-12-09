#!/usr/bin/env node
import { createProcessEnv } from './process-env-main.js'
import { run } from './run.js'

try {
  process.exitCode = await run(
    process.argv.slice(2),
    {
      stdout: (text) => process.stdout.write(text),
      stderr: (text) => process.stderr.write(text),
    },
    createProcessEnv,
  )
} catch (error) {
  process.stderr.write(`sirus: ${error instanceof Error ? error.message : String(error)}\n`)
  process.exitCode = 1
}
