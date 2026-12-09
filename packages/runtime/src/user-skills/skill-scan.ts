import { readFile, readdir, realpath, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { isInside } from '../project-folders.js'
import {
  MAX_SKILLS,
  MAX_SKILL_FILE_BYTES,
  SKILL_FILE,
  type BrokenSkill,
  type ScanEntry,
  type SkillSource,
} from './skill-format.js'
import { parseSkillFile } from './skill-parse.js'

const isMissing = (error: unknown): boolean =>
  typeof error === 'object' &&
  error !== null &&
  'code' in error &&
  (error.code === 'ENOENT' || error.code === 'ENOTDIR')

/** " (permission denied)" for an error with a known code, else nothing. */
const reasonOf = (error: unknown): string => {
  const code = typeof error === 'object' && error !== null && 'code' in error ? error.code : ''
  if (code === 'EACCES' || code === 'EPERM') return ' (permission denied)'
  return typeof code === 'string' && code !== '' ? ` (${code})` : ''
}

const broken = (
  source: SkillSource,
  folder: string,
  name: string,
  ...problems: readonly string[]
): BrokenSkill => ({ valid: false, name, source, folder, problems })

interface Candidate {
  readonly source: SkillSource
  readonly name: string
  readonly folder: string
  readonly realRoot: string
}

/** The text of a folder's SKILL.md, or what is wrong with it. `undefined` text: no such file. */
async function readSkillFile(
  realFolder: string,
): Promise<{ text: string } | { problem: string } | undefined> {
  let file: string
  try {
    file = await realpath(join(realFolder, SKILL_FILE))
  } catch (error) {
    if (isMissing(error)) return undefined
    return { problem: `${SKILL_FILE} cannot be read.` }
  }
  if (!isInside(realFolder, file))
    return { problem: `${SKILL_FILE} is a link that leaves the skill folder.` }
  const info = await stat(file).catch(() => undefined)
  if (!info?.isFile()) return { problem: `${SKILL_FILE} is not a file.` }
  if (info.size > MAX_SKILL_FILE_BYTES) {
    return { problem: `${SKILL_FILE} is larger than ${String(MAX_SKILL_FILE_BYTES / 1024)} KB.` }
  }
  try {
    return { text: await readFile(file, 'utf8') }
  } catch {
    return { problem: `${SKILL_FILE} cannot be read.` }
  }
}

/** One folder of a skills root: a skill, a broken one, or nothing (not a skill folder). */
async function inspect(candidate: Candidate): Promise<ScanEntry | undefined> {
  const { source, name, folder, realRoot } = candidate
  let realFolder: string
  try {
    realFolder = await realpath(folder)
  } catch {
    return undefined
  }
  if (!isInside(realRoot, realFolder)) {
    return broken(source, folder, name, 'This folder is a link that leaves the skills folder.')
  }
  const info = await stat(realFolder).catch(() => undefined)
  if (!info?.isDirectory()) return undefined
  const file = await readSkillFile(realFolder)
  if (file === undefined) return undefined
  if ('problem' in file) return broken(source, folder, name, file.problem)
  const parsed = parseSkillFile(file.text)
  if (!parsed.ok) return broken(source, folder, parsed.name ?? name, ...parsed.problems)
  return { valid: true, source, folder, realFolder, ...parsed.skill }
}

/**
 * The skills in one root: each direct subfolder that holds a SKILL.md (no deeper). A missing
 * root is not an error. At most `MAX_SKILLS` folders are looked at, in name order. Never throws.
 */
export async function scanSkillsRoot(
  root: string,
  source: SkillSource,
): Promise<readonly ScanEntry[]> {
  let realRoot: string
  let names: readonly string[]
  try {
    realRoot = await realpath(root)
    names = (await readdir(realRoot, { withFileTypes: true }))
      .filter((entry) => !entry.name.startsWith('.') && !entry.isFile())
      .map((entry) => entry.name)
      .sort()
      .slice(0, MAX_SKILLS)
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT') {
      return []
    }
    const label = source === 'global' ? 'Skills folder' : 'Project skills folder'
    return [broken(source, root, label, `${label} cannot be read${reasonOf(error)}.`)]
  }
  const found = await Promise.all(
    names.map((name) => inspect({ source, name, folder: join(root, name), realRoot })),
  )
  return found.filter((entry): entry is ScanEntry => entry !== undefined)
}
