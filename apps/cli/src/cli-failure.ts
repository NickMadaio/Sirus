import type { z } from 'zod'

/** A problem the user can fix (bad option, refused action). `run` prints it and exits with `exitCode`. */
export class CliFailure extends Error {
  readonly exitCode: number

  constructor(message: string, exitCode = 1) {
    super(message)
    this.name = 'CliFailure'
    this.exitCode = exitCode
  }
}

/** Exit code for an action SIRUS refused until the user adds `--yes`. */
export const EXIT_REFUSED = 2
/** Exit code after Ctrl+C, by shell convention. */
export const EXIT_INTERRUPTED = 130

/** Parse CLI input with a Zod schema; a mismatch becomes a short, readable failure. */
export function parseCliInput<Schema extends z.ZodType>(
  schema: Schema,
  input: unknown,
  what: string,
): z.output<Schema> {
  const parsed = schema.safeParse(input)
  if (parsed.success) return parsed.data
  const problems = parsed.error.issues.map((issue) => {
    const where = issue.path.join('.')
    return where === '' ? issue.message : `${where}: ${issue.message}`
  })
  throw new CliFailure(`Invalid ${what}: ${problems.join('; ')}`)
}
