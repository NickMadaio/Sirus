import { SettingsSchema, type Settings } from '@sirus/app-api'
import { readSettingsFile, writeSettingsFile } from '@sirus/setup'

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
  /**
   * Whether a change reaches the running core. A change that does not (first-run progress, the
   * brain's path) is saved at once: it neither waits for a running turn nor rebuilds the core.
   * Default: every change does.
   */
  readonly affectsCore?: (previous: Settings, next: Settings) => boolean
}

/** A JSON file (mode 0600), written atomically. A missing or unreadable file means defaults. */
export function createFileSettingsStore(options: FileSettingsStoreOptions): SettingsStore {
  const load = async (): Promise<Settings> =>
    (await readSettingsFile(options.path)) ?? options.defaults

  return {
    load,
    async save(input) {
      const settings = SettingsSchema.parse(input)
      options.validate?.(settings)
      const write = async (): Promise<Settings> => {
        await writeSettingsFile(options.path, settings)
        await options.onSaved?.(settings)
        return settings
      }
      const quiet = options.affectsCore?.(await load(), settings) === false
      if (quiet) {
        await writeSettingsFile(options.path, settings)
        return settings
      }
      return await (options.guard === undefined ? write() : options.guard(write))
    },
  }
}
