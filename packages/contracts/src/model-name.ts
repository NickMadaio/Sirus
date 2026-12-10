import { z } from 'zod'

const MAX_MODEL_NAME = 100

/**
 * A model name to download: `name` or `name:tag`, as the runtime's library spells them. Lowercase
 * letters, digits and single `.` `_` `-` separators in the name; the tag may also hold capitals
 * (`q4_K_M`). No slashes, no scheme, no host, no path: a name here can never point at a URL or a
 * file.
 */
export const PullModelNameSchema = z
  .string()
  .min(1)
  .max(MAX_MODEL_NAME)
  .regex(
    /^[a-z0-9]+([._-][a-z0-9]+)*(:[A-Za-z0-9]+([._-][A-Za-z0-9]+)*)?$/,
    'a model name like "name" or "name:tag" (namespaced names such as user/model or hf.co/... are not supported yet)',
  )

export type PullModelName = z.infer<typeof PullModelNameSchema>

/**
 * Whether a model name points at a hosted model: a `:cloud` tag, or a tag ending `-cloud`
 * (`gpt-oss:120b-cloud`). Such a model runs on someone else's machine.
 */
export function isCloudModelName(name: string): boolean {
  const tag = name.includes(':') ? (name.split(':').pop() ?? '') : ''
  return tag === 'cloud' || tag.endsWith('-cloud')
}

/** A model that runs on this machine: a valid pull name that is not a cloud model. */
export const LocalModelNameSchema = PullModelNameSchema.refine((name) => !isCloudModelName(name), {
  error: 'a cloud model runs off this machine; choose one that runs on this Mac',
})
