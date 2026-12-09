import { constants, promises as fsp } from 'node:fs'
import { errorCode } from './fs-util.js'

export interface BrainStat {
  readonly isDirectory: boolean
  readonly mtimeMs: number
  readonly size: number
}

export interface BrainDirEntry {
  readonly name: string
  readonly isDirectory: boolean
}

/** The read-side file system the finder uses. Inject a fake to simulate drives and permissions. */
export interface BrainFs {
  /** Stats a path; `null` when it does not exist. */
  stat(path: string): Promise<BrainStat | null>
  readFile(path: string): Promise<string>
  readdir(path: string): Promise<readonly BrainDirEntry[]>
  isWritable(path: string): Promise<boolean>
  realpath(path: string): Promise<string>
}

export const nodeBrainFs: BrainFs = {
  async stat(path) {
    try {
      const stats = await fsp.stat(path)
      return { isDirectory: stats.isDirectory(), mtimeMs: stats.mtimeMs, size: stats.size }
    } catch (error) {
      const code = errorCode(error)
      if (code === 'ENOENT' || code === 'ENOTDIR') return null
      throw error
    }
  },
  readFile: (path) => fsp.readFile(path, 'utf8'),
  async readdir(path) {
    const entries = await fsp.readdir(path, { withFileTypes: true })
    return entries.map((entry) => ({ name: entry.name, isDirectory: entry.isDirectory() }))
  },
  async isWritable(path) {
    try {
      await fsp.access(path, constants.W_OK)
      return true
    } catch {
      return false
    }
  },
  async realpath(path) {
    try {
      return await fsp.realpath(path)
    } catch {
      return path
    }
  },
}
