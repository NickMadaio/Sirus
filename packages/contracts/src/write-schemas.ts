import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { buildJsonSchemas, schemaFileName, serializeSchema } from './json-schema.js'

// Node-only: kept out of the package index so browser bundles (the desktop
// app imports the contracts) never pull in node:fs.

/** Write every schema into `dir`, returning the file names written. */
export async function writeJsonSchemas(dir: string): Promise<readonly string[]> {
  try {
    await mkdir(dir, { recursive: true })
    const entries = Object.entries(buildJsonSchemas())
    const names = entries.map(([name]) => schemaFileName(name))
    await Promise.all(
      entries.map(([name, schema]) =>
        writeFile(join(dir, schemaFileName(name)), serializeSchema(schema)),
      ),
    )
    return names
  } catch (error) {
    const reason = String(error)
    throw new Error(`Failed to write JSON Schemas to ${dir}: ${reason}`, { cause: error })
  }
}
