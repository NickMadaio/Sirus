import { AsyncLocalStorage } from 'node:async_hooks'
import { randomBytes } from 'node:crypto'
import { chmod, mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { DEFAULT_SHORTCUT, SettingsSchema, type Settings } from '@sirus/app-api'
import { ollamaUrlFromEnv } from '@sirus/runtime'
import type { Env, SettingsPort } from './types.js'

/** The saved settings, or `undefined` when the file is missing or does not validate. */
export async function readSettingsFile(path: string): Promise<Settings | undefined> {
  try {
    const parsed = SettingsSchema.safeParse(JSON.parse(await readFile(path, 'utf8')))
    return parsed.success ? parsed.data : undefined
  } catch {
    return undefined
  }
}

const tails = new Map<string, Promise<unknown>>()
const held = new AsyncLocalStorage<ReadonlySet<string>>()

/**
 * Run `work` alone: one at a time per settings file in this process, in the order asked. Work
 * that is already inside the lock for this file runs straight away (so a save made while the
 * lock is held does not wait on itself).
 */
export function withSettingsLock<T>(path: string, work: () => Promise<T>): Promise<T> {
  const mine = held.getStore() ?? new Set<string>()
  if (mine.has(path)) return work()
  const run = async (): Promise<T> => held.run(new Set([...mine, path]), work)
  const next = (tails.get(path) ?? Promise.resolve()).then(run, run)
  const tail = next.catch(() => undefined)
  tails.set(path, tail)
  void tail.then(() => {
    if (tails.get(path) === tail) tails.delete(path)
  })
  return next
}

async function isUnreadable(path: string): Promise<boolean> {
  let text: string
  try {
    text = await readFile(path, 'utf8')
  } catch {
    return false
  }
  try {
    return !SettingsSchema.safeParse(JSON.parse(text)).success
  } catch {
    return true
  }
}

/** Keep a settings file SIRUS cannot read: rename it, so saving does not destroy it. */
async function setCorruptAside(path: string): Promise<string | undefined> {
  if (!(await isUnreadable(path))) return undefined
  const aside = join(dirname(path), `settings.corrupt-${String(Date.now())}.json`)
  await rename(path, aside)
  return aside
}

/**
 * A JSON file (mode 0600), written atomically through a temp file of its own. A file that cannot
 * be read is moved aside first; its new path is returned.
 */
export async function writeSettingsFile(
  path: string,
  settings: Settings,
): Promise<string | undefined> {
  return withSettingsLock(path, async () => {
    await mkdir(dirname(path), { recursive: true })
    const aside = await setCorruptAside(path)
    const temp = `${path}.${String(process.pid)}.${randomBytes(6).toString('hex')}.tmp`
    await writeFile(temp, `${JSON.stringify(settings, null, 2)}\n`, { mode: 0o600 })
    await chmod(temp, 0o600)
    await rename(temp, path)
    return aside
  })
}

const present = (value: string | undefined): string | undefined =>
  value === undefined || value === '' ? undefined : value

/** What the app starts with before the user changes anything. */
export function defaultSettings(env: Env): Settings {
  const searxngUrl = present(env.SIRUS_SEARXNG_URL)
  return {
    runtime: { kind: 'ollama', baseUrl: ollamaUrlFromEnv(env) },
    orchestrator: false,
    search: {
      ...(searxngUrl === undefined ? {} : { searxngUrl }),
      ddgs: true,
      cloudKeyless: true,
      browserFallback: true,
    },
    shortcut: DEFAULT_SHORTCUT,
    workspaceRoots: [],
  }
}

/** A settings port over one file, with defaults until the user saves something. */
export function createSettingsFilePort(
  path: string,
  defaults: Settings,
  onWarning?: (text: string) => void,
): SettingsPort {
  return {
    load: async (): Promise<Settings> => (await readSettingsFile(path)) ?? defaults,
    save: async (next: Settings): Promise<Settings> => {
      const settings = SettingsSchema.parse(next)
      const aside = await writeSettingsFile(path, settings)
      if (aside !== undefined) {
        onWarning?.(
          `The settings file could not be read, so SIRUS kept it as ${aside} and started fresh.`,
        )
      }
      return settings
    },
    exclusive: (work) => withSettingsLock(path, work),
  }
}
