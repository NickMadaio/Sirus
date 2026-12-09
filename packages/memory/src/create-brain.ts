import { randomUUID } from 'node:crypto'
import { promises as fsp } from 'node:fs'
import path from 'node:path'
import { SirusError, toIsoTimestamp, systemClock, type Clock } from '@sirus/contracts'
import { nodeBrainFs, type BrainFs } from './brain-fs.js'
import { openBrain, type BrainHandle } from './brain-handle.js'
import { AGENTS_README, CREATED_FOLDERS, factsStub } from './brain-layout.js'
import { atomicWriteFile } from './fs-util.js'
import {
  BRAIN_DIR,
  BRAIN_FORMAT,
  DEFAULT_AGENTS_DIR,
  SCHEMA_VERSION,
  WRITER_VERSION,
  readMarker,
  writeMarker,
  type BrainMarker,
} from './marker.js'
import { recordLocator, recordSeen, type LocatorOutcome } from './record-brain.js'

export interface BrainSetupDeps {
  readonly locatorFile?: string
  readonly clock?: Clock
  readonly newId?: () => string
  readonly app?: string
  readonly fs?: BrainFs
}

export interface BrainSetupResult {
  readonly brain: BrainHandle
  readonly locator: LocatorOutcome
}

const IGNORABLE = new Set(['.DS_Store', 'Thumbs.db', 'desktop.ini'])
const SIRUS_AGENTS_DIR = 'SIRUS Agents'

function resolved(deps: BrainSetupDeps): Required<Omit<BrainSetupDeps, 'locatorFile'>> & {
  locatorFile?: string
} {
  const base = {
    clock: deps.clock ?? systemClock,
    newId: deps.newId ?? randomUUID,
    app: deps.app ?? 'sirus',
    fs: deps.fs ?? nodeBrainFs,
  }
  return deps.locatorFile === undefined ? base : { ...base, locatorFile: deps.locatorFile }
}

function newMarker(
  root: string,
  mode: BrainMarker['mode'],
  agentsDir: string,
  deps: ReturnType<typeof resolved>,
): BrainMarker {
  const base = {
    format: BRAIN_FORMAT,
    schemaVersion: SCHEMA_VERSION,
    minWriterVersion: WRITER_VERSION,
    id: deps.newId(),
    createdBy: deps.app,
    createdAt: toIsoTimestamp(deps.clock.now()),
    mode,
    lastSeenPath: root,
  } as const
  return agentsDir === DEFAULT_AGENTS_DIR ? base : { ...base, agentsDir }
}

async function finish(
  root: string,
  marker: BrainMarker,
  deps: ReturnType<typeof resolved>,
  replaceLocator: boolean,
): Promise<BrainSetupResult> {
  await writeMarker(root, marker)
  const locator = await recordLocator(root, marker, deps, replaceLocator)
  return { brain: await openBrain(deps.fs, root, marker), locator }
}

async function requireDirectory(fs: BrainFs, root: string): Promise<void> {
  const stat = await fs.stat(root)
  if (stat?.isDirectory !== true) {
    throw new SirusError('validation', `"${root}" is not a folder that exists`)
  }
}

async function writeIfAbsent(file: string, content: string): Promise<void> {
  try {
    await fsp.writeFile(file, content, { encoding: 'utf8', flag: 'wx' })
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
  }
}

/** Create a new brain (schema v1) in an empty or missing folder. */
export async function createBrain(
  rootPath: string,
  options: BrainSetupDeps = {},
): Promise<BrainSetupResult> {
  const deps = resolved(options)
  const root = path.resolve(rootPath)
  const existing = (await deps.fs.stat(root)) === null ? [] : await deps.fs.readdir(root)
  if (existing.some((entry) => !IGNORABLE.has(entry.name))) {
    throw new SirusError(
      'validation',
      `"${root}" is not empty. Adopt it as a brain, or pick another folder.`,
    )
  }
  await fsp.mkdir(root, { recursive: true })
  await Promise.all(
    CREATED_FOLDERS.map((dir) => fsp.mkdir(path.join(root, dir), { recursive: true })),
  )
  const real = await deps.fs.realpath(root)
  const date = toIsoTimestamp(deps.clock.now()).slice(0, 10)
  await atomicWriteFile(path.join(root, DEFAULT_AGENTS_DIR, 'README.md'), AGENTS_README)
  await atomicWriteFile(path.join(root, DEFAULT_AGENTS_DIR, 'Facts.md'), factsStub(date, deps.app))
  return finish(real, newMarker(real, 'created', DEFAULT_AGENTS_DIR, deps), deps, false)
}

/** Adopt an existing notes folder. Adds only `Agents/` (or `SIRUS Agents/`) and `.brain/`. */
export async function adoptBrain(
  rootPath: string,
  options: BrainSetupDeps = {},
): Promise<BrainSetupResult> {
  const deps = resolved(options)
  const root = await deps.fs.realpath(path.resolve(rootPath))
  await requireDirectory(deps.fs, root)
  if ((await readMarker(deps.fs, root)).kind !== 'missing') {
    throw new SirusError('validation', `"${root}" already has a brain marker. Locate it instead.`)
  }
  const taken = (await deps.fs.stat(path.join(root, DEFAULT_AGENTS_DIR))) !== null
  const agentsDir = taken ? SIRUS_AGENTS_DIR : DEFAULT_AGENTS_DIR
  const date = toIsoTimestamp(deps.clock.now()).slice(0, 10)
  await fsp.mkdir(path.join(root, agentsDir, 'Sessions'), { recursive: true })
  await fsp.mkdir(path.join(root, BRAIN_DIR), { recursive: true })
  await writeIfAbsent(path.join(root, agentsDir, 'README.md'), AGENTS_README)
  await writeIfAbsent(path.join(root, agentsDir, 'Facts.md'), factsStub(date, deps.app))
  return finish(root, newMarker(root, 'adopted', agentsDir, deps), deps, false)
}

/** Validate a brain the user picked by hand, record where it is, and make it the locator's brain. */
export async function locateBrain(
  rootPath: string,
  options: BrainSetupDeps = {},
): Promise<BrainSetupResult> {
  const deps = resolved(options)
  const root = await deps.fs.realpath(path.resolve(rootPath))
  const read = await readMarker(deps.fs, root)
  if (read.kind !== 'ok') {
    throw new SirusError('validation', `"${root}" does not contain a valid brain (${read.kind}).`)
  }
  const handle = await openBrain(deps.fs, root, read.marker)
  const marker = handle.readOnly ? read.marker : await recordSeen(root, read.marker)
  const locator = handle.readOnly ? 'skipped' : await recordLocator(root, marker, deps, true)
  return { brain: { ...handle, marker }, locator }
}
