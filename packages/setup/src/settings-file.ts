import { chmod, mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { DEFAULT_SHORTCUT, SettingsSchema, type Settings } from '@sirus/app-api'
import { ollamaUrlFromEnv } from '@sirus/runtime'
import type { Env } from './types.js'

/** The saved settings, or `undefined` when the file is missing or does not validate. */
export async function readSettingsFile(path: string): Promise<Settings | undefined> {
  try {
    const parsed = SettingsSchema.safeParse(JSON.parse(await readFile(path, 'utf8')))
    return parsed.success ? parsed.data : undefined
  } catch {
    return undefined
  }
}

/** A JSON file (mode 0600), written atomically. */
export async function writeSettingsFile(path: string, settings: Settings): Promise<void> {
  await mkdir(dirname(path), { recursive: true })
  const temp = `${path}.tmp`
  await writeFile(temp, `${JSON.stringify(settings, null, 2)}\n`, { mode: 0o600 })
  await chmod(temp, 0o600)
  await rename(temp, path)
}

const present = (value: string | undefined): string | undefined =>
  value === undefined || value === '' ? undefined : value

/** What the app starts with before the user changes anything. */
export function defaultSettings(env: Env): Settings {
  const searxngUrl = present(env.SIRUS_SEARXNG_URL)
  return {
    runtime: { kind: 'ollama', baseUrl: ollamaUrlFromEnv(env) },
    orchestrator: false,
    search: { ...(searxngUrl === undefined ? {} : { searxngUrl }), ddgs: true },
    shortcut: DEFAULT_SHORTCUT,
    workspaceRoots: [],
  }
}

/** A settings port over one file, with defaults until the user saves something. */
export function createSettingsFilePort(path: string, defaults: Settings) {
  return {
    load: async (): Promise<Settings> => (await readSettingsFile(path)) ?? defaults,
    save: async (next: Settings): Promise<Settings> => {
      const settings = SettingsSchema.parse(next)
      await writeSettingsFile(path, settings)
      return settings
    },
  }
}
