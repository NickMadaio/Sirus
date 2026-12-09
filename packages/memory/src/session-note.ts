import path from 'node:path'
import { z } from 'zod'
import { parseContract } from '@sirus/contracts'
import { agentsDirOf } from './marker.js'
import { serializeNote, setField, type ParsedNote } from './frontmatter.js'
import type { BrainHandle } from './brain-handle.js'
import type { NoteWriter, WriteResult } from './note-writer.js'

export const SessionSummarySchema = z.strictObject({
  id: z.string().min(1),
  title: z.string().min(1),
  app: z.string().min(1).default('sirus'),
  project: z.string().min(1).optional(),
  startedAt: z.iso.datetime(),
  endedAt: z.iso.datetime().optional(),
  turns: z.number().int().nonnegative().optional(),
  summary: z.string(),
  decisions: z.array(z.string()).default([]),
  filesTouched: z.array(z.string()).default([]),
  /** Extra `[[wiki-link]]` targets, such as notes the session touched. */
  links: z.array(z.string()).default([]),
})

export type SessionSummary = z.input<typeof SessionSummarySchema>

const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)$/i
const MAX_SLUG = 48

/** A file-name-safe slug: no reserved characters or Windows device names, and short. */
export function slugify(title: string): string {
  const slug = title
    .normalize('NFKD')
    .replaceAll(/[^\w\s-]/g, '')
    .trim()
    .toLowerCase()
    .replaceAll(/[\s_]+/g, '-')
    .replaceAll(/-+/g, '-')
    .slice(0, MAX_SLUG)
    .replaceAll(/^-|-$/g, '')
  if (slug === '') return 'session'
  return RESERVED.test(slug) ? `s-${slug}` : slug
}

function bullets(items: readonly string[], empty: string): string {
  return items.length === 0 ? `_${empty}_` : items.map((item) => `- ${item}`).join('\n')
}

function wikiLink(target: string): string {
  return `[[${target.replace(/^\[\[|\]\]$/g, '')}]]`
}

function bodyOf(session: z.output<typeof SessionSummarySchema>, dailyLink: string): string {
  const projectLink =
    session.project === undefined ? wikiLink(dailyLink) : wikiLink(session.project)
  const links = [projectLink, ...session.links.map(wikiLink)]
  return [
    `# ${session.title.replaceAll(/\s+/g, ' ')}`,
    '',
    '## Summary',
    '',
    session.summary.trim() === '' ? '_No summary._' : session.summary.trim(),
    '',
    '## Decisions',
    '',
    bullets(session.decisions, 'None recorded.'),
    '',
    '## Files touched',
    '',
    bullets(
      session.filesTouched.map((file) => `\`${file}\``),
      'None.',
    ),
    '',
    '## Links',
    '',
    bullets(links, 'None.'),
    '',
  ].join('\n')
}

function render(session: z.output<typeof SessionSummarySchema>, dailyLink: string): string {
  const date = session.startedAt.slice(0, 10)
  const fields: readonly (readonly [string, string | number | readonly string[]])[] = [
    ['type', 'session'],
    ['status', session.endedAt === undefined ? 'open' : 'closed'],
    ['created', date],
    ['updated', (session.endedAt ?? session.startedAt).slice(0, 10)],
    ['tags', ['sirus', 'session']],
    ...(session.project === undefined ? [] : [['project', wikiLink(session.project)] as const]),
    ['created_by', 'sirus'],
    ['app', session.app],
    ['session_id', session.id],
    ['started', session.startedAt],
    ...(session.endedAt === undefined ? [] : [['ended', session.endedAt] as const]),
    ...(session.turns === undefined ? [] : [['turns', session.turns] as const]),
  ]
  const empty: ParsedNote = { frontmatter: null, body: bodyOf(session, dailyLink), eol: '\n' }
  return serializeNote(fields.reduce((note, [key, value]) => setField(note, key, value), empty))
}

export interface SessionNoteInput {
  readonly brain: BrainHandle
  readonly writer: NoteWriter
  readonly session: SessionSummary
}

/** Write `Agents/Sessions/YYYY/YYYY-MM-DD-<slug>.md`. An existing note is never overwritten. */
export async function writeSessionNote(input: SessionNoteInput): Promise<WriteResult> {
  const session = parseContract(SessionSummarySchema, input.session, 'session note')
  const agents = agentsDirOf(input.brain.marker)
  const date = session.startedAt.slice(0, 10)
  const dailyLink = path.posix.join(agents, 'Daily', date)
  const text = render(session, dailyLink)
  const dir = path.posix.join(agents, 'Sessions', date.slice(0, 4))
  const base = `${date}-${slugify(session.title)}`
  const first = await input.writer.write(`${dir}/${base}.md`, text, null)
  if (first.ok || first.reason !== 'exists') return first
  const suffix = slugify(session.id).slice(0, 8)
  return input.writer.write(`${dir}/${base}-${suffix}.md`, text, null)
}
