import { rm } from 'node:fs/promises'
import { SettingsSchema, type Settings } from '@sirus/app-api'
import { readSettingsFile, withSettingsLock, writeSettingsFile } from '@sirus/setup'

/** Where settings live. The server reads and writes through this. */
export interface SettingsStore {
  load(): Promise<Settings>
  save(settings: Settings): Promise<Settings>
  /** Run a read-then-save with no other save in between (shared with first-run setup). */
  exclusive<T>(work: () => Promise<T>): Promise<T>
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
  /** Told when a file that could not be read was moved aside instead of overwritten. */
  readonly onWarning?: (text: string) => void
  readonly affectsCore?: (previous: Settings, next: Settings) => boolean
}

/** A JSON file (mode 0600), written atomically. A missing or unreadable file means defaults. */
export function createFileSettingsStore(options: FileSettingsStoreOptions): SettingsStore {
  const load = async (): Promise<Settings> =>
    (await readSettingsFile(options.path)) ?? options.defaults
  const lock = <T>(work: () => Promise<T>): Promise<T> => withSettingsLock(options.path, work)
  const write = async (settings: Settings): Promise<void> => {
    const aside = await writeSettingsFile(options.path, settings)
    if (aside !== undefined) {
      options.onWarning?.(
        `The settings file could not be read, so SIRUS kept it as ${aside} and started fresh.`,
      )
    }
  }

  // Put the file back as it was. A failure here never replaces the error that caused the rollback.
  const restore = async (previous: Settings | undefined): Promise<void> => {
    try {
      if (previous === undefined) await rm(options.path, { force: true })
      else await write(previous)
    } catch (rollbackError) {
      const reason = rollbackError instanceof Error ? rollbackError.message : String(rollbackError)
      options.onWarning?.(`The settings change could not be undone either (${reason}).`)
    }
  }

  return {
    load,
    exclusive: lock,
    async save(input) {
      const settings = SettingsSchema.parse(input)
      options.validate?.(settings)
      const guarded = async (): Promise<Settings> =>
        lock(async () => {
          // The file as it was: `undefined` means there was none (or none SIRUS could read).
          const previous = await readSettingsFile(options.path)
          await write(settings)
          try {
            await options.onSaved?.(settings)
          } catch (error) {
            // The change did not take effect, so it must not stay saved either: the app is told
            // "not saved" and would otherwise find it saved when Settings is opened again.
            await restore(previous)
            throw error
          }
          return settings
        })
      // A change the running core does not see is saved at once, but still one save at a time.
      const quiet = await lock(async () => {
        if (options.affectsCore?.(await load(), settings) !== false) return false
        await write(settings)
        return true
      })
      if (quiet) return settings
      return await (options.guard === undefined ? guarded() : options.guard(guarded))
    },
  }
}
