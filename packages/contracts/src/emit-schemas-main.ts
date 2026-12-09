import { fileURLToPath } from 'node:url'
import { writeJsonSchemas } from './write-schemas.js'

const outDir = fileURLToPath(new URL('../schema/', import.meta.url))

try {
  const written = await writeJsonSchemas(outDir)
  process.stdout.write(`Wrote ${String(written.length)} schemas to ${outDir}\n`)
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`)
  process.exitCode = 1
}
