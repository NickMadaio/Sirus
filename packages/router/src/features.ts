import { z } from 'zod'
import { mentionsApp } from './app-mention.js'
import { RouterSkillSchema, type RouterSkill } from './types.js'

export const ATTACHMENT_KINDS = ['image', 'pdf', 'code', 'text', 'other'] as const
export type AttachmentKind = (typeof ATTACHMENT_KINDS)[number]

const IMAGE = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'heic', 'bmp', 'tiff'])
const CODE = new Set([
  'ts', 'tsx', 'js', 'jsx', 'mjs', 'py', 'rs', 'go', 'java', 'c', 'cc', 'cpp', 'h', 'swift',
  'kt', 'rb', 'php', 'sh', 'sql', 'json', 'yaml', 'yml', 'toml',
]) // prettier-ignore
const TEXT = new Set(['md', 'txt', 'csv', 'rtf', 'log'])

/** What kind of file a name or path is, from its extension. */
export function attachmentKind(name: string): AttachmentKind {
  const extension = /\.([A-Za-z0-9]+)$/.exec(name)?.[1]?.toLowerCase() ?? ''
  if (IMAGE.has(extension)) return 'image'
  if (extension === 'pdf') return 'pdf'
  if (CODE.has(extension)) return 'code'
  return TEXT.has(extension) ? 'text' : 'other'
}

export const RequestFeaturesSchema = z.strictObject({
  text: z.string(),
  /** Characters of the request, trimmed. */
  length: z.number().int().nonnegative(),
  /** The kinds of the attached files, without repeats. */
  attachments: z.array(z.enum(ATTACHMENT_KINDS)),
  gitRepo: z.boolean(),
  /** The request asks to operate one of the apps installed on this machine. */
  appMention: z.boolean().default(false),
  /** A skill the user asked for by name; it always wins. */
  explicitSkill: RouterSkillSchema.optional(),
})

export type RequestFeatures = z.output<typeof RequestFeaturesSchema>

export interface FeatureInput {
  readonly text: string
  /** File names or paths of attached files. */
  readonly attachments?: readonly string[]
  readonly gitRepo?: boolean
  /** Names of the apps on this machine (the router matches them; it knows none itself). */
  readonly appNames?: readonly string[]
  readonly explicitSkill?: RouterSkill | undefined
}

/** The facts the policy table matches on. Pure. */
export function extractFeatures(input: FeatureInput): RequestFeatures {
  const text = input.text.trim()
  const kinds = [...new Set((input.attachments ?? []).map(attachmentKind))]
  return {
    text,
    length: text.length,
    attachments: kinds,
    gitRepo: input.gitRepo ?? false,
    appMention: mentionsApp(text, input.appNames ?? []),
    ...(input.explicitSkill === undefined ? {} : { explicitSkill: input.explicitSkill }),
  }
}
