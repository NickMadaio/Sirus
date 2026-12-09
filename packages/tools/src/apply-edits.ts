import { closestLine, locate, type MatchStrategy } from './edit-match.js'

export interface Edit {
  readonly search: string
  readonly replace: string
}

export type ApplyResult =
  | { readonly ok: true; readonly content: string; readonly strategies: readonly MatchStrategy[] }
  | { readonly ok: false; readonly message: string }

function toEol(text: string, eol: '\n' | '\r\n'): string {
  const unix = text.replace(/\r\n/g, '\n')
  return eol === '\n' ? unix : unix.replace(/\n/g, '\r\n')
}

function stripTrailingNewline(text: string): string {
  return text.endsWith('\r\n') ? text.slice(0, -2) : text.endsWith('\n') ? text.slice(0, -1) : text
}

function describeFailure(index: number, content: string, search: string): string {
  const hint = closestLine(content, search)
  const near = hint === undefined ? '' : ` (${hint})`
  return `Edit ${index + 1}: search text not found${near}. Re-read the file and copy the lines exactly.`
}

/**
 * Apply search/replace edits in order, each to the result of the one before. All or nothing:
 * the first edit that cannot be placed uniquely fails the whole batch.
 */
export function applyEdits(original: string, edits: readonly Edit[]): ApplyResult {
  const eol = original.includes('\r\n') ? '\r\n' : '\n'
  let content = original
  const strategies: MatchStrategy[] = []
  for (const [index, edit] of edits.entries()) {
    const search = toEol(edit.search, eol)
    const outcome = locate(content, search)
    if (outcome.kind === 'none')
      return { ok: false, message: describeFailure(index, content, search) }
    if (outcome.kind === 'ambiguous') {
      const lines = outcome.lines.join(', ')
      return {
        ok: false,
        message: `Edit ${index + 1}: search text matches ${outcome.lines.length} places (lines ${lines}). Add surrounding lines to make it unique.`,
      }
    }
    const { range, strategy } = outcome
    const replace = toEol(edit.replace, eol)
    const text = strategy === 'exact' ? replace : stripTrailingNewline(replace)
    content = content.slice(0, range.start) + text + content.slice(range.end)
    strategies.push(strategy)
  }
  return { ok: true, content, strategies }
}
