import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join, basename } from 'node:path'
import { z } from 'zod'
import {
  IdSchema,
  IsoTimestampSchema,
  SirusError,
  parseContract,
  toIsoTimestamp,
  type Clock,
  type IdGen,
} from '@sirus/contracts'
import {
  checkSelectedFolder,
  createProjectFolder,
  folderKey,
  nameFromFolder,
  realPathOf,
  sanitizeProjectName,
  type FolderEnv,
} from './project-folders.js'

export const GENERAL_PROJECT = 'general'
const GENERAL_STAMP = '1970-01-01T00:00:00.000Z'
const SIRUS_FOLDER = 'SIRUS'
const GENERAL_FOLDER = 'General'

export const ProjectRecordSchema = z.strictObject({
  id: IdSchema,
  name: z.string().min(1).max(200),
  /** The absolute, link-free folder SIRUS works in for this project's chats. */
  folder: z.string().min(1).refine(isAbsolute, { error: 'must be an absolute path' }),
  kind: z.enum(['general', 'folder']),
  createdAt: IsoTimestampSchema,
})
export type ProjectRecord = z.infer<typeof ProjectRecordSchema>

/** A project with how many chats it holds. */
export type ProjectWithCount = ProjectRecord & { readonly sessionCount: number }

const ProjectsFileSchema = z.strictObject({ projects: z.array(ProjectRecordSchema) })

/** How a project is made: a new folder, or an existing one adopted. */
export const CreateProjectInputSchema = z.discriminatedUnion('mode', [
  z.strictObject({
    mode: z.literal('create'),
    name: z.string().min(1).max(200),
    parent: z.string().min(1).optional(),
  }),
  z.strictObject({
    mode: z.literal('select'),
    folder: z.string().min(1),
    name: z.string().min(1).max(200).optional(),
  }),
])
export type CreateProjectInput = z.infer<typeof CreateProjectInputSchema>

export interface ProjectStore {
  /** The General project first, then the rest in the order they were made. */
  list(): Promise<readonly ProjectRecord[]>
  /**
   * The project for an id. An id nothing owns (a chat from before projects had folders, such as
   * "Inbox") gets a record named after it that works in the General folder.
   */
  ensure(id: string): Promise<ProjectRecord>
  create(input: CreateProjectInput): Promise<ProjectRecord>
  /** Change the name only; General keeps its name. */
  rename(id: string, name: string): Promise<ProjectRecord>
  /** Forget the project. Its folder on disk is never touched. */
  remove(id: string): Promise<ProjectRecord>
  /** `<home>/SIRUS/General`, made if it is not there. */
  generalFolder(): Promise<string>
}

export interface ProjectStoreOptions {
  /** `<dataDir>/projects.json`. */
  readonly file: string
  readonly env: FolderEnv
  /** Replaces `<home>/SIRUS/General` as the General folder. */
  readonly generalFolder?: string | undefined
  readonly clock: Clock
  readonly idGen: IdGen
}

async function writeAtomic(path: string, text: string): Promise<void> {
  const temp = `${path}.${randomUUID()}.tmp`
  try {
    await writeFile(temp, text)
    await rename(temp, path)
  } catch (error) {
    await rm(temp, { force: true })
    throw error
  }
}

const isMissing = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT'

/** Ids the store makes for projects; one without a record is a removed project, not an old one. */
export const isCreatedProjectId = (id: string): boolean => id.startsWith('proj_')

/**
 * The saved projects. A file that cannot be read as projects is set aside (not deleted), so one
 * bad write never locks the app out of its projects.
 */
async function readFolderProjects(
  file: string,
  stamp: () => string,
): Promise<readonly ProjectRecord[]> {
  let text: string
  try {
    text = await readFile(file, 'utf8')
  } catch (error) {
    if (isMissing(error)) return []
    throw error
  }
  try {
    return parseContract(ProjectsFileSchema, JSON.parse(text) as unknown, 'projects file').projects
  } catch {
    await rename(file, `${file}.bad-${stamp().replaceAll(/[:.]/g, '-')}`)
    return []
  }
}

const unknownProject = (id: string): SirusError =>
  new SirusError('validation', `No project "${id}".`, { details: { notFound: true } })

/** Projects on disk: General is computed from the home folder; the rest live in one JSON file. */
export function createProjectStore(options: ProjectStoreOptions): ProjectStore {
  const { file, env, clock, idGen } = options
  let queue: Promise<unknown> = Promise.resolve()
  /** One change at a time, so a read-modify-write never loses an update. */
  const serial = <T>(work: () => Promise<T>): Promise<T> => {
    const next = queue.then(work, work)
    queue = next.catch(() => undefined)
    return next
  }
  const now = (): string => toIsoTimestamp(clock.now())
  const generalPath = options.generalFolder ?? join(env.home, SIRUS_FOLDER, GENERAL_FOLDER)
  const generalRecord = (folder: string): ProjectRecord => ({
    id: GENERAL_PROJECT,
    name: 'General',
    folder,
    kind: 'general',
    createdAt: GENERAL_STAMP,
  })

  async function generalFolder(): Promise<string> {
    // A folder the caller named is theirs to have made; only the default one is made here.
    if (options.generalFolder === undefined) await mkdir(generalPath, { recursive: true })
    return realPathOf(generalPath)
  }
  async function save(projects: readonly ProjectRecord[]): Promise<void> {
    await mkdir(dirname(file), { recursive: true })
    await writeAtomic(file, `${JSON.stringify({ projects }, null, 2)}\n`)
  }
  const stored = (): Promise<readonly ProjectRecord[]> => readFolderProjects(file, now)

  async function assertNotAdopted(folder: string, known: readonly ProjectRecord[]): Promise<void> {
    const keyOf = (path: string): string => folderKey(env.platform, path)
    const used = [await generalFolder(), ...known.map((project) => project.folder)]
    const taken = used.some((path) => keyOf(path) === keyOf(folder))
    if (taken) {
      throw new SirusError(
        'validation',
        'That folder is already a project (or the General folder).',
      )
    }
  }

  async function made(input: CreateProjectInput): Promise<string> {
    if (input.mode === 'select') {
      return checkSelectedFolder(env, input.folder)
    }
    return createProjectFolder(env, {
      name: input.name,
      parent: input.parent ?? join(env.home, SIRUS_FOLDER),
    })
  }

  return {
    generalFolder,
    async list() {
      await generalFolder()
      return [generalRecord(await generalFolder()), ...(await stored())]
    },
    ensure: (id) =>
      serial(async () => {
        if (id === GENERAL_PROJECT) {
          return generalRecord(await generalFolder())
        }
        const known = await stored()
        const found = known.find((project) => project.id === id)
        if (found !== undefined) return found
        // A removed project's chats are General's now; only pre-folder names get a record.
        if (isCreatedProjectId(id)) return generalRecord(await generalFolder())
        const record = parseContract(
          ProjectRecordSchema,
          { id, name: id, folder: await generalFolder(), kind: 'folder', createdAt: now() },
          'migrated project',
        )
        await save([...known, record])
        return record
      }),
    create: (rawInput) =>
      serial(async () => {
        const input = parseContract(CreateProjectInputSchema, rawInput, 'new project')
        const known = await stored()
        const folder = await made(input)
        // A created folder can be an empty one that is already a project, so check both modes.
        await assertNotAdopted(folder, known)
        const record: ProjectRecord = parseContract(
          ProjectRecordSchema,
          {
            id: idGen.next('proj'),
            name:
              input.name === undefined
                ? nameFromFolder(basename(folder))
                : sanitizeProjectName(input.name),
            folder,
            kind: 'folder',
            createdAt: now(),
          },
          'new project',
        )
        await save([...known, record])
        return record
      }),
    rename: (id, name) =>
      serial(async () => {
        if (id === GENERAL_PROJECT) {
          throw new SirusError('validation', 'General keeps its name.')
        }
        const known = await stored()
        const found = known.find((project) => project.id === id)
        if (found === undefined) throw unknownProject(id)
        const next = { ...found, name: sanitizeProjectName(name) }
        await save(known.map((project) => (project.id === id ? next : project)))
        return next
      }),
    remove: (id) =>
      serial(async () => {
        if (id === GENERAL_PROJECT) {
          throw new SirusError('validation', 'General cannot be removed.')
        }
        const known = await stored()
        const found = known.find((project) => project.id === id)
        if (found === undefined) throw unknownProject(id)
        await save(known.filter((project) => project.id !== id))
        return found
      }),
  }
}
