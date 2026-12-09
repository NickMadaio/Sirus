import { wikiTargetKey, type BrainNote } from '@sirus/app-api'
import type { WikiLinks } from '../ui/MarkdownView.js'

/** Turns a note's `[[links]]` into the viewer's resolver: a target the core found opens its note. */
export function linkResolver(note: BrainNote, open: (path: string) => void): WikiLinks {
  const known = new Map(note.links.map((link) => [link.target, link.path]))
  return {
    resolve: (target) => known.get(wikiTargetKey(target)) ?? null,
    open,
  }
}

const MINUTE = 60_000

/** "5 min ago", "3 h ago", "2 d ago"; "just now" under a minute. */
export function agoText(modifiedMs: number, now: number): string {
  const minutes = Math.floor((now - modifiedMs) / MINUTE)
  if (!Number.isFinite(minutes) || minutes < 1) return 'just now'
  if (minutes < 60) return `${String(minutes)} min ago`
  if (minutes < 1440) return `${String(Math.floor(minutes / 60))} h ago`
  return `${String(Math.floor(minutes / 1440))} d ago`
}

/** The folder part of a note path, for the list ("Projects"); empty for a top-level note. */
export function folderOf(path: string): string {
  const at = path.lastIndexOf('/')
  return at < 0 ? '' : path.slice(0, at)
}

export function noteCountText(count: number): string {
  return count === 1 ? '1 note' : `${String(count)} notes`
}
