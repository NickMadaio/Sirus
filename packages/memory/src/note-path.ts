import { promises as fsp } from 'node:fs'
import path from 'node:path'
import { SirusError } from '@sirus/contracts'
import { BRAIN_DIR } from './marker.js'

function outside(rel: string): SirusError {
  return new SirusError('policy_denied', `"${rel}" is outside the brain, so it was not touched.`)
}

async function realAncestor(target: string): Promise<string> {
  let current = target
  for (;;) {
    try {
      return await fsp.realpath(current)
    } catch {
      const parent = path.dirname(current)
      if (parent === current) return current
      current = parent
    }
  }
}

function inside(root: string, candidate: string): boolean {
  const relative = path.relative(root, candidate)
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative))
}

export interface NotePath {
  /** The brain-relative path with forward slashes. */
  readonly rel: string
  readonly abs: string
}

/**
 * Resolve a note path against the brain. Refuses absolute paths, `..` escapes, symlinks that
 * leave the brain, and (unless `allowInternal`) anything under `.brain/`.
 */
export async function resolveNotePath(
  root: string,
  input: string,
  allowInternal = false,
): Promise<NotePath> {
  if (input.trim() === '' || input.includes('\0') || path.isAbsolute(input)) throw outside(input)
  const abs = path.resolve(root, input)
  if (!inside(root, abs) || abs === root) throw outside(input)
  const rel = path.relative(root, abs).split(path.sep).join('/')
  // Compared without regard to case: on a case-insensitive volume `.Brain/` is the same folder.
  const lowered = rel.toLowerCase()
  const brainDir = BRAIN_DIR.toLowerCase()
  if (!allowInternal && (lowered === brainDir || lowered.startsWith(`${brainDir}/`))) {
    throw outside(input)
  }
  const realRoot = await fsp.realpath(root)
  if (!inside(realRoot, await realAncestor(abs))) throw outside(input)
  return { rel, abs }
}
