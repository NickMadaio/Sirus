/** Stands in for any part of a word whose value is only known at run time. */
export const DYNAMIC = '￼'

/** One shell word after quote removal. `$NAME` stays in the text; `DYNAMIC` marks computed parts. */
export interface Word {
  readonly text: string
  /** True when the text contains computed parts (command substitution and the like). */
  readonly dynamic: boolean
  /** Every command that runs while this word is expanded, flattened in run order. */
  readonly subs: readonly SimpleCommand[]
}

export type RedirectOp = '>' | '>>' | '>|' | '&>' | '&>>' | '<>' | '>&' | '<' | '<<' | '<<<' | '<&'

export interface Heredoc {
  /** The text between the delimiter lines. Filled in once the lexer reaches the body. */
  body: string
  /** True when the delimiter was quoted, so the body is not expanded. */
  readonly literal: boolean
}

export interface Redirect {
  readonly op: RedirectOp
  readonly fd: number | undefined
  readonly target: Word
  readonly heredoc: Heredoc | undefined
}

export interface EnvAssign {
  readonly name: string
  readonly value: Word
}

/** One command with its arguments, as the shell would run it. */
export interface SimpleCommand {
  readonly argv: readonly Word[]
  readonly redirects: readonly Redirect[]
  /** `FOO=1 cmd` prefixes, and the assignments of wrappers such as `env`. */
  readonly env: readonly EnvAssign[]
  /** Wrappers peeled off the front, outermost first: `sudo`, `env`, `bash -c`, `eval`... */
  readonly wrappers: readonly string[]
  /** Commands joined by `|` share a pipeline id; `pipePos` is the position in it. */
  readonly pipeline: number
  readonly pipePos: number
  /** Operands come from stdin or `find`, so they are not visible here (`xargs`, `-exec`). */
  readonly implicitArgs: boolean
  /** Every command that runs while this command's words are expanded. */
  readonly subs: readonly SimpleCommand[]
}

export interface ParsedShell {
  /** All commands in run order, including those inside substitutions and `-c` strings. */
  readonly commands: readonly SimpleCommand[]
  readonly hasSubstitution: boolean
  readonly hasSubshell: boolean
  /** The text could not be fully understood: callers must treat it as at least `confirm`. */
  readonly unparseable: boolean
  /** Why it was unparseable, in plain words. */
  readonly problems: readonly string[]
}

export function wordTexts(command: SimpleCommand): readonly string[] {
  return command.argv.map((word) => word.text)
}
