import { mkdir, readFile, readdir, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { SirusError } from '@sirus/contracts'
import { TaskEntrySchema, type TaskEntry } from './task-types.js'

/** Where task state lives, so a status call works after a restart. */
export interface TaskStore {
  save(entry: TaskEntry): Promise<void>
  /** `undefined` for an unknown id or an unreadable file. */
  load(taskId: string): Promise<TaskEntry | undefined>
  list(): Promise<readonly string[]>
}

const SAFE_ID = /^task_[A-Za-z0-9-]{1,64}$/

/** Ids come from the client, so they never reach the file system unless they match this. */
export function assertTaskId(taskId: string): void {
  if (!SAFE_ID.test(taskId)) throw new SirusError('validation', `"${taskId}" is not a task id.`)
}

/** `<dataDir>/mcp-tasks/<id>.json`, written to a temp file and renamed. */
export function createFileTaskStore(dataDir: string): TaskStore {
  const dir = join(dataDir, 'mcp-tasks')
  const pathOf = (taskId: string): string => join(dir, `${taskId}.json`)
  return {
    async save(entry) {
      assertTaskId(entry.record.taskId)
      await mkdir(dir, { recursive: true })
      const temp = `${pathOf(entry.record.taskId)}.${String(process.pid)}.tmp`
      await writeFile(temp, `${JSON.stringify(entry)}\n`, { mode: 0o600 })
      await rename(temp, pathOf(entry.record.taskId))
    },
    async load(taskId) {
      assertTaskId(taskId)
      try {
        const parsed = TaskEntrySchema.safeParse(JSON.parse(await readFile(pathOf(taskId), 'utf8')))
        return parsed.success ? parsed.data : undefined
      } catch {
        return undefined
      }
    },
    async list() {
      try {
        const names = await readdir(dir)
        return names
          .filter((name) => name.endsWith('.json'))
          .map((name) => name.slice(0, -'.json'.length))
          .filter((id) => SAFE_ID.test(id))
      } catch {
        return []
      }
    },
  }
}

/** An in-memory store for tests. */
export function createMemoryTaskStore(): TaskStore {
  let entries: ReadonlyMap<string, TaskEntry> = new Map()
  return {
    save: (entry) => {
      entries = new Map([...entries, [entry.record.taskId, entry]])
      return Promise.resolve()
    },
    load: (taskId) => Promise.resolve(entries.get(taskId)),
    list: () => Promise.resolve([...entries.keys()]),
  }
}
