import { dirname, join, sep } from 'node:path'

/** The helper's executable inside its app bundle, relative to the folder that holds the bundle. */
export const HELPER_BINARY = join('SIRUS Helper.app', 'Contents', 'MacOS', 'sirus-helper')

export const HELPER_ENV_VAR = 'SIRUS_HELPER_PATH'

export const HELPER_MISSING_MESSAGE =
  "The SIRUS helper isn't installed, so SIRUS can't use apps yet. Build it with helpers/mac/scripts/bundle.sh, or use a SIRUS.app built with pnpm app:build."

export interface HelperLookup {
  /** `computer.helperPath` from the config. */
  readonly explicit?: string | undefined
  readonly env: Readonly<Record<string, string | undefined>>
  readonly dataDir: string
  /** The folder this module lives in; a checkout is found relative to it. */
  readonly moduleDir: string
  readonly exists: (path: string) => boolean
}

const present = (value: string | undefined): string | undefined =>
  value === undefined || value === '' ? undefined : value

/**
 * Whether this code runs from a source checkout: a `.git` somewhere above it, and not installed
 * under `node_modules` (a package there could carry a helper nobody built).
 */
export function inGitCheckout(moduleDir: string, exists: (path: string) => boolean): boolean {
  if (moduleDir.split(sep).includes('node_modules')) return false
  for (let dir = moduleDir; ; dir = dirname(dir)) {
    if (exists(join(dir, '.git'))) return true
    if (dirname(dir) === dir) return false
  }
}

/**
 * The helper shipped inside SIRUS.app, when this code runs from the app's own executable
 * (`<name>.app/Contents/MacOS`): `Contents/Helpers/SIRUS Helper.app`.
 */
export function bundledHelper(moduleDir: string): string | undefined {
  const parts = moduleDir.split(sep)
  const [app, contents, macos] = parts.slice(-3)
  const inApp = app?.endsWith('.app') === true && contents === 'Contents' && macos === 'MacOS'
  return inApp ? join(dirname(moduleDir), 'Helpers', HELPER_BINARY) : undefined
}

/**
 * Where the helper may be, best first: the configured path, `SIRUS_HELPER_PATH`, the copy
 * inside SIRUS.app, the data folder, then a build inside the repository this code runs from.
 * Pure; nothing is touched.
 */
export function helperCandidates(lookup: HelperLookup): readonly string[] {
  const checkout = join(lookup.moduleDir, '..', '..', '..', 'helpers', 'mac', 'build')
  const fromCheckout = inGitCheckout(lookup.moduleDir, lookup.exists)
  return [
    present(lookup.explicit),
    present(lookup.env[HELPER_ENV_VAR]),
    bundledHelper(lookup.moduleDir),
    join(lookup.dataDir, 'helpers', HELPER_BINARY),
    ...(fromCheckout ? [join(checkout, HELPER_BINARY)] : []),
  ].filter((path): path is string => path !== undefined)
}

/** The first candidate that exists, or undefined when the helper is not installed. */
export function discoverHelper(lookup: HelperLookup): string | undefined {
  return helperCandidates(lookup).find((path) => lookup.exists(path))
}
