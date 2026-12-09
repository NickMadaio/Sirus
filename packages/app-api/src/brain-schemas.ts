import { z } from 'zod'

const NotePath = z.string().min(1).max(1024)

/** Where the brain stands. Without one, the viewer shows how to set it up. */
export const BrainSummarySchema = z.discriminatedUnion('available', [
  z.object({
    available: z.literal(true),
    path: z.string(),
    noteCount: z.number().int().nonnegative(),
    readOnly: z.boolean(),
  }),
  z.object({
    available: z.literal(false),
    /** The saved path when there is one but it can't be read; absent when none was ever set. */
    path: z.string().optional(),
    reason: z.string(),
  }),
])
export type BrainSummary = z.infer<typeof BrainSummarySchema>

export const BrainNoteItemSchema = z.object({
  path: NotePath,
  title: z.string(),
  /** Set for search results: the matching text, plain. */
  snippet: z.string().optional(),
  modifiedMs: z.number().optional(),
})
export type BrainNoteItem = z.infer<typeof BrainNoteItemSchema>

export const BrainNotesQuerySchema = z.object({
  q: z.string().max(500).optional(),
  limit: z.coerce.number().int().min(1).max(500).optional(),
})
export type BrainNotesQuery = z.infer<typeof BrainNotesQuerySchema>

export const BrainNotesSchema = z.object({ notes: z.array(BrainNoteItemSchema) })
export type BrainNotes = z.infer<typeof BrainNotesSchema>

export const BrainNoteQuerySchema = z.object({ path: NotePath })

export const BrainNoteSchema = z.object({
  path: NotePath,
  title: z.string(),
  tags: z.array(z.string()),
  /** Markdown, without its frontmatter. The viewer renders it; it never becomes HTML here. */
  body: z.string(),
  truncated: z.boolean(),
  modifiedMs: z.number(),
  /** Each `[[link]]` in the note, and the note it opens (null when there is none). */
  links: z.array(z.object({ target: z.string(), path: NotePath.nullable() })),
})
export type BrainNote = z.infer<typeof BrainNoteSchema>

export const BrainBacklinksSchema = z.object({ notes: z.array(BrainNoteItemSchema) })
export type BrainBacklinks = z.infer<typeof BrainBacklinksSchema>

/** A `[[link]]` target the way the core keys it: no alias, heading or `.md`; lower-case. */
export function wikiTargetKey(raw: string): string {
  const name = raw.split('|')[0]?.split('#')[0]?.trim() ?? ''
  return name.replaceAll('\\', '/').replace(/\.md$/i, '').toLowerCase()
}
