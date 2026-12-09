import path from 'node:path'
import { z } from 'zod'
import { SirusError } from '@sirus/contracts'
import type { BrainFs } from './brain-fs.js'
import { atomicWriteFile, errorCode } from './fs-util.js'

export const BRAIN_FORMAT = 'sirus-brain'
/** The schema this build writes. */
export const SCHEMA_VERSION = 1
/** The writer version of this build; a brain whose `minWriterVersion` is higher opens read-only. */
export const WRITER_VERSION = 1
export const BRAIN_DIR = '.brain'
export const MARKER_FILE = path.join(BRAIN_DIR, 'brain.json')

/** `.brain/brain.json`. Loose, so a field a newer app adds survives a rewrite. */
export const BrainMarkerSchema = z.looseObject({
  format: z.literal(BRAIN_FORMAT),
  schemaVersion: z.number().int().positive(),
  minWriterVersion: z.number().int().positive(),
  id: z.uuidv4(),
  createdBy: z.string().min(1),
  createdAt: z.iso.datetime(),
  mode: z.enum(['created', 'adopted']),
  lastSeenPath: z.string().min(1),
  /** Folder (relative to the brain) holding the agent notes; `SIRUS Agents` when `Agents` was taken. */
  agentsDir: z.string().min(1).optional(),
})

export type BrainMarker = z.infer<typeof BrainMarkerSchema>

export const DEFAULT_AGENTS_DIR = 'Agents'

export function agentsDirOf(marker: BrainMarker): string {
  return marker.agentsDir ?? DEFAULT_AGENTS_DIR
}

export type MarkerRead =
  | { readonly kind: 'ok'; readonly marker: BrainMarker }
  | { readonly kind: 'missing' }
  | { readonly kind: 'invalid'; readonly reason: string }
  | { readonly kind: 'unreadable'; readonly reason: string }

export function markerPath(root: string): string {
  return path.join(root, MARKER_FILE)
}

/** Read and validate the marker of the folder at `root`. */
export async function readMarker(fs: BrainFs, root: string): Promise<MarkerRead> {
  let text: string
  try {
    text = await fs.readFile(markerPath(root))
  } catch (error) {
    const code = errorCode(error)
    if (code === 'ENOENT' || code === 'ENOTDIR') return { kind: 'missing' }
    return { kind: 'unreadable', reason: error instanceof Error ? error.message : String(error) }
  }
  let json: unknown
  try {
    json = JSON.parse(text)
  } catch {
    return { kind: 'invalid', reason: 'brain.json is not valid JSON' }
  }
  const parsed = BrainMarkerSchema.safeParse(json)
  return parsed.success
    ? { kind: 'ok', marker: parsed.data }
    : { kind: 'invalid', reason: parsed.error.issues.map((issue) => issue.message).join('; ') }
}

export async function writeMarker(root: string, marker: BrainMarker): Promise<void> {
  const checked = BrainMarkerSchema.safeParse(marker)
  if (!checked.success)
    throw new SirusError('validation', 'Refusing to write an invalid brain marker')
  await atomicWriteFile(markerPath(root), `${JSON.stringify(checked.data, null, 2)}\n`)
}
