import { z } from 'zod'
import { SirusError } from '@sirus/contracts'
import type { FrontAppInfo } from './deps.js'

/** `lsappinfo front` prints a serial number such as `ASN:0x0-0xb57b57:`. */
const AsnSchema = z.string().regex(/^ASN:[0-9a-fA-Fx-]+:?$/)

export function parseFrontAsn(output: string): string {
  const parsed = AsnSchema.safeParse(output.trim())
  if (!parsed.success) throw new SirusError('tool_failed', 'lsappinfo gave no front app.')
  return parsed.data
}

const NAME = /"LSDisplayName"\s*=\s*"([^"]*)"/
const BUNDLE = /"CFBundleIdentifier"\s*=\s*"([^"]*)"/

/** The name and bundle id from `lsappinfo info -only name -only bundleid <asn>`. */
export function parseAppInfo(output: string): FrontAppInfo {
  const name = NAME.exec(output)?.[1]?.trim()
  if (name === undefined || name === '') {
    throw new SirusError('tool_failed', 'lsappinfo did not name the front app.')
  }
  const bundleId = BUNDLE.exec(output)?.[1]?.trim()
  return { name, bundleId: bundleId === undefined || bundleId === '' ? undefined : bundleId }
}

/** App names from `lsappinfo visibleProcessList`: `ASN:0x0-0x1-"Name": ASN:...`. */
export function parseVisibleApps(output: string): readonly string[] {
  const names = [...output.matchAll(/ASN:[0-9a-fA-Fx-]+?-"([^"\n]+)"/g)].map((m) => m[1] ?? '')
  return [...new Set(names.map((name) => name.trim()).filter((name) => name !== ''))]
}
