import path from 'node:path'
import type { BrainHandle } from './brain-handle.js'
import { agentsDirOf } from './marker.js'
import type { NoteWriter, WriteResult } from './note-writer.js'

export const GENERAL_FACTS = 'General'

export interface FactInput {
  readonly brain: BrainHandle
  readonly writer: NoteWriter
  readonly fact: string
  readonly project?: string | undefined
}

export function factsPath(brain: BrainHandle): string {
  return path.posix.join(agentsDirOf(brain.marker), 'Facts.md')
}

/** Append a fact to `Facts.md` inside a log block, under the project's section (or General). */
export function appendFact(input: FactInput): Promise<WriteResult> {
  const cleaned = input.project?.replaceAll(/[\r\n#]+/g, ' ').trim() ?? ''
  const heading = cleaned === '' ? GENERAL_FACTS : cleaned
  return input.writer.appendLog(factsPath(input.brain), input.fact, heading)
}
