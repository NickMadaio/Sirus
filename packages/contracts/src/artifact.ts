import { z } from 'zod'
import { IdSchema, type Contract } from './primitives.js'

export const ARTIFACT_KINDS = ['file', 'diff', 'table', 'link', 'screenshot'] as const

export const ArtifactKindSchema = z.enum(ARTIFACT_KINDS)

export type ArtifactKind = z.infer<typeof ArtifactKindSchema>

/** Something the turn produced, sent as soon as it exists. */
export const ArtifactSchema = z
  .strictObject({
    id: IdSchema,
    kind: ArtifactKindSchema,
    title: z.string().min(1),
    /** A file path (relative to the turn's cwd, or absolute) or a URL. */
    location: z.string().min(1).optional(),
    mimeType: z.string().min(1).optional(),
    /** Inline text, e.g. a diff or a markdown table. */
    content: z.string().optional(),
    stepId: IdSchema.optional(),
  })
  .refine((artifact) => artifact.location !== undefined || artifact.content !== undefined, {
    error: 'an artifact needs a location or inline content',
  })

export type Artifact = Contract<typeof ArtifactSchema>

/**
 * A numbered source in the result. The harness attaches these from tool
 * results actually used, never from the model's memory.
 */
export const SourceSchema = z.strictObject({
  n: z.number().int().positive(),
  title: z.string().min(1),
  /** URL, or file path with an optional `#L<line>` anchor. */
  location: z.string().min(1),
  kind: z.enum(['web', 'file', 'tool']),
  /** The tool call whose result this came from. */
  callId: IdSchema.optional(),
})

export type Source = Contract<typeof SourceSchema>
