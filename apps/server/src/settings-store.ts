import { chmod, mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { SettingsSchema, type Settings } from '@sirus/app-api'

/** Where settings live. The server reads and writes through this. */
export interface SettingsStore {
  load(): Promise<Settings>
  save(settings: Settings): Promise<Settings>
}

export interface FileSettingsStoreOptions {
  readonly path: string
  /** Used until the user saves something. */
  readonly defaults: Settings
  /** Throws to refuse a value (before anything is written). */
  readonly validate?: (settings: Settings) => void
  /** Wraps the whole save; the server uses it to refuse a change while a turn is running. */
  readonly guard?: <T>(work: () => Promise<T>) => Promise<T>
  /** Runs after a successful save, so new turns see the change. */
  readonly onSaved?: (settings: Settings) => void | Promise<void>
}

async function readSaved(path: string): Promise<Settings | undefined> {
  try {
    const parsed = SettingsSchema.safeParse(JSON.parse(await readFile(path, 'utf8')))
    return parsed.success ? parsed.data : undefined
  } catch {
    return undefined
  }
}

/** A JSON file (mode 0600), written atomically. A missing or unreadable file means defaults. */
export function createFileSettingsStore(options: FileSettingsStoreOptions): SettingsStore {
  return {
    async load() {
      return (await readSaved(options.path)) ?? options.defaults
    },
    async save(input) {
      const settings = SettingsSchema.parse(input)
      options.validate?.(settings)
      const write = async (): Promise<Settings> => {
        await mkdir(dirname(options.path), { recursive: true })
        const temp = `${options.path}.tmp`
        await writeFile(temp, `${JSON.stringify(settings, null, 2)}\n`, { mode: 0o600 })
        await chmod(temp, 0o600)
        await rename(temp, options.path)
        await options.onSaved?.(settings)
        return settings
      }
      return await (options.guard === undefined ? write() : options.guard(write))
    },
  }
}
