import { isAbsolute, join, relative, resolve } from 'node:path'
import type {
  Settings,
  SetupBrainBody,
  SetupBrainDone,
  SetupBrainFind,
  BrainInfo,
} from '@sirus/app-api'
import { SirusError } from '@sirus/contracts'
import {
  adoptBrain,
  createBrain,
  findBrain,
  locateBrain,
  locatorFilePath,
  nodeBrainFs,
  type BrainHandle,
  type BrainSetupResult,
  type FindBrainResult,
} from '@sirus/memory'
import type { SetupDeps } from './types.js'

const SYNC_MARKERS: readonly (readonly [RegExp, string])[] = [
  [/Mobile Documents|CloudDocs/i, 'iCloud'],
  [/OneDrive/i, 'OneDrive'],
]

export const SCAN_EXPLANATION =
  'SIRUS can look for an existing brain in your Documents folder, two levels deep. ' +
  'On a Mac this may make the system ask whether SIRUS can read Documents, so it only looks when you say so.'

function documentsDir(deps: SetupDeps): string {
  return join(deps.homeDir, 'Documents')
}

/** Where "Create" puts a new brain unless the user picks a folder. */
export function defaultBrainPath(deps: SetupDeps): string {
  return join(documentsDir(deps), 'Brain')
}

/** `~` and `~/folder` mean the user's home folder. */
export function expandHome(input: string, homeDir: string): string {
  const text = input.trim()
  if (text === '~') return homeDir
  return text.startsWith('~/') || text.startsWith('~\\') ? join(homeDir, text.slice(2)) : text
}

function locatorFile(deps: SetupDeps): string {
  return locatorFilePath({ platform: deps.platform, home: deps.homeDir, env: deps.env })
}

function infoOf(handle: BrainHandle): BrainInfo {
  return {
    path: handle.root,
    id: handle.marker.id,
    mode: handle.marker.mode,
    readOnly: handle.readOnly,
  }
}

async function syncNoteFor(deps: SetupDeps): Promise<string | undefined> {
  const fs = deps.brainFs ?? nodeBrainFs
  const real = await fs.realpath(documentsDir(deps))
  const hit = SYNC_MARKERS.find(([pattern]) => pattern.test(real))
  return hit === undefined
    ? undefined
    : `Your Documents folder is synced by ${hit[1]}, so a brain there will sync too. That is fine, but good to know.`
}

function toFind(result: FindBrainResult): Omit<SetupBrainFind, 'defaultPath' | 'scanned'> {
  switch (result.status) {
    case 'found':
      return { status: 'found', reason: result.reason, brain: infoOf(result.brain), candidates: [] }
    case 'choose':
      return {
        status: 'choose',
        reason: result.reason,
        candidates: result.candidates.map((candidate) => ({
          path: candidate.root,
          id: candidate.marker.id,
          noteCount: candidate.noteCount,
          lastModifiedMs: candidate.lastModifiedMs,
        })),
      }
    case 'unavailable':
      return {
        status: 'unavailable',
        reason: result.reason,
        candidates: [],
        unavailablePath: result.path,
      }
    case 'none':
      return { status: 'none', reason: result.reason, candidates: [] }
  }
}

/**
 * Look for the user's brain: their settings, then the shared locator, then (only if asked) a
 * scan of Documents. It reads and never writes.
 */
export async function findSetupBrain(
  deps: SetupDeps,
  settings: Settings,
  scan: boolean,
): Promise<SetupBrainFind> {
  const result = await findBrain({
    settingsPath: settings.brainPath,
    locator: locatorFile(deps),
    scanRoots: scan ? [documentsDir(deps)] : [],
    ...(deps.brainFs === undefined ? {} : { fs: deps.brainFs }),
  })
  const syncNote = await syncNoteFor(deps)
  return {
    ...toFind(result),
    defaultPath: defaultBrainPath(deps),
    scanned: scan,
    ...(syncNote === undefined ? {} : { syncNote }),
  }
}

/** A path the user typed, made absolute and kept out of SIRUS's own data folder. */
export function checkBrainPath(deps: SetupDeps, input: string): string {
  const expanded = expandHome(input, deps.homeDir)
  if (!isAbsolute(expanded)) {
    throw new SirusError('validation', 'Enter a full folder path, such as ~/Documents/Brain.')
  }
  const target = resolve(expanded)
  const inside = relative(resolve(deps.dataDir), target)
  if (inside === '' || (!inside.startsWith('..') && !isAbsolute(inside))) {
    throw new SirusError('validation', "A brain can't live inside SIRUS's own data folder.")
  }
  return target
}

async function run(
  deps: SetupDeps,
  body: SetupBrainBody,
  target: string,
): Promise<BrainSetupResult> {
  const options = {
    locatorFile: locatorFile(deps),
    clock: deps.clock,
    ...(deps.brainFs === undefined ? {} : { fs: deps.brainFs }),
  }
  if (body.action === 'create') return createBrain(target, options)
  if (body.action === 'adopt') return adoptBrain(target, options)
  return locateBrain(target, options)
}

function notesFor(result: BrainSetupResult, body: SetupBrainBody): string[] {
  const notes: string[] = []
  if (result.brain.readOnly) {
    notes.push('This brain is read-only here, so SIRUS can read it but not add to it.')
  }
  if (result.locator === 'kept-existing') {
    notes.push('Another app already told the shared locator where its brain is, so that was kept.')
  }
  if (result.locator === 'failed') {
    notes.push('SIRUS could not write the shared locator. It still knows where this brain is.')
  }
  if (body.action === 'adopt') {
    notes.push('Your existing files were not moved, renamed or changed.')
  }
  return notes
}

/** Create, adopt or locate a brain, and remember its path in the settings. */
export async function applySetupBrain(
  deps: SetupDeps,
  settings: Settings,
  body: SetupBrainBody,
): Promise<{ readonly done: SetupBrainDone; readonly settings: Settings }> {
  const target = checkBrainPath(deps, body.path)
  const result = await run(deps, body, target)
  return {
    done: {
      brain: infoOf(result.brain),
      locator: result.locator,
      notes: notesFor(result, body),
    },
    settings: { ...settings, brainPath: result.brain.root },
  }
}
