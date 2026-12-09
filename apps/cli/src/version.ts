import { readFileSync } from 'node:fs'
import { z } from 'zod'

const PackageJsonSchema = z.object({ version: z.string().min(1) })

const PACKAGE_JSON_URL = new URL('../package.json', import.meta.url)

export function parsePackageVersion(text: string): string {
  try {
    return PackageJsonSchema.parse(JSON.parse(text)).version
  } catch (error) {
    const reason = String(error)
    throw new Error(`Could not read a version from package.json: ${reason}`, { cause: error })
  }
}

/** The CLI's own version, read from its package.json (one level above src/ and dist/). */
export function readCliVersion(): string {
  return parsePackageVersion(readFileSync(PACKAGE_JSON_URL, 'utf8'))
}
