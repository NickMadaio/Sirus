import { readFile, readdir, realpath, stat } from 'node:fs/promises'
import { isAbsolute, resolve } from 'node:path'
import { isInside } from '../project-folders.js'
import { MAX_SKILL_FILE_BYTES, SKILL_FILE } from './skill-format.js'

const LIST_DEPTH = 3
const LIST_LIMIT = 60
const SKIPPED = new Set(['node_modules'])
const BINARY_SNIFF_BYTES = 8000

/** The files of a skill folder as relative paths (forward slashes), without SKILL.md or links. */
export async function listSkillFiles(realFolder: string): Promise<readonly string[]> {
  const found: string[] = []
  const walk = async (dir: string, prefix: string, depth: number): Promise<void> => {
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
    for (const entry of [...entries].sort((a, b) => (a.name < b.name ? -1 : 1))) {
      if (found.length >= LIST_LIMIT) return
      if (entry.name.startsWith('.') || SKIPPED.has(entry.name)) continue
      const relative = `${prefix}${entry.name}`
      if (entry.isFile() && relative !== SKILL_FILE) found.push(relative)
      else if (entry.isDirectory() && depth < LIST_DEPTH) {
        await walk(resolve(dir, entry.name), `${relative}/`, depth + 1)
      }
    }
  }
  await walk(realFolder, '', 1)
  return found
}

/** Why a requested path is refused before the disk is touched, or `undefined` when it is fine. */
export function refusePath(path: string): string | undefined {
  if (path.trim() === '') return 'Give a path inside the skill folder.'
  if (path.includes('\0')) return 'That path is not valid.'
  if (isAbsolute(path) || /^[a-zA-Z]:/.test(path) || /^[\\/]/.test(path)) {
    return 'Give a path relative to the skill folder, not an absolute one.'
  }
  if (path.split(/[\\/]+/).includes('..')) return 'A path may not contain "..".'
  return undefined
}

export type SkillFileRead =
  { readonly ok: true; readonly text: string } | { readonly ok: false; readonly message: string }

/** Read one text file inside a skill folder, held there by real path and capped in size. */
export async function readSkillFile(realFolder: string, path: string): Promise<SkillFileRead> {
  const refused = refusePath(path)
  if (refused !== undefined) return { ok: false, message: refused }
  let real: string
  try {
    real = await realpath(resolve(realFolder, path))
  } catch {
    return { ok: false, message: `No file "${path}" in this skill.` }
  }
  if (!isInside(realFolder, real)) {
    return { ok: false, message: 'That path leaves the skill folder, so it was not read.' }
  }
  const info = await stat(real).catch(() => undefined)
  if (!info?.isFile()) {
    return { ok: false, message: `"${path}" is not a file.` }
  }
  if (info.size > MAX_SKILL_FILE_BYTES) {
    return {
      ok: false,
      message: `"${path}" is larger than ${String(MAX_SKILL_FILE_BYTES / 1024)} KB, so it was not read.`,
    }
  }
  const bytes = await readFile(real).catch(() => undefined)
  if (bytes === undefined) return { ok: false, message: `"${path}" could not be read.` }
  if (bytes.subarray(0, BINARY_SNIFF_BYTES).includes(0)) {
    return { ok: false, message: `"${path}" looks like a binary file, so it was not read.` }
  }
  return { ok: true, text: bytes.toString('utf8') }
}
