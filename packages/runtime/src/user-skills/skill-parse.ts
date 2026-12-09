import { getString, parseNote, type ParsedNote } from '@sirus/memory'
import { SkillFrontmatterSchema } from './skill-format.js'

export interface ParsedSkill {
  readonly name: string
  readonly description: string
  readonly whenToUse: string | undefined
  readonly body: string
}

export type SkillParseResult =
  | { readonly ok: true; readonly skill: ParsedSkill }
  | { readonly ok: false; readonly name: string | undefined; readonly problems: readonly string[] }

const BLOCK_MARK = /^[>|][+-]?$/

function unquote(inline: string): string {
  if (inline.startsWith('"')) {
    try {
      const value: unknown = JSON.parse(inline)
      if (typeof value === 'string') return value
    } catch {
      // Not valid JSON escapes: fall through and strip the quotes as they are.
    }
    return inline.replace(/^"/, '').replace(/"$/, '')
  }
  if (inline.startsWith("'") && inline.endsWith("'") && inline.length >= 2) {
    return inline.slice(1, -1).replaceAll("''", "'")
  }
  return inline.replace(/\s+#.*$/, '')
}

/** One key as text: plain, quoted, or a `>` / `|` block, with continuation lines folded in. */
function scalarOf(note: ParsedNote, key: string): string | undefined {
  const entry = note.frontmatter?.entries.find((candidate) => candidate.key === key)
  const first = entry?.lines[0]
  if (entry === undefined || first === undefined) return undefined
  const inline = first.slice(first.indexOf(':') + 1).trim()
  const rest = entry.lines.slice(1).map((line) => line.trim())
  if (BLOCK_MARK.test(inline)) {
    return inline.startsWith('|')
      ? rest.join('\n').trim()
      : rest.filter((line) => line !== '').join(' ')
  }
  const extra = rest.filter((line) => line !== '')
  if (/^["']/.test(inline) && extra.length === 0) return unquote(inline)
  return [unquote(inline), ...extra].filter((part) => part !== '').join(' ')
}

const describeIssue = (path: readonly PropertyKey[], message: string): string =>
  path.length === 0 ? message : `${path.map(String).join('.')}: ${message}`

/** Read a SKILL.md. Never throws: a file that cannot be used says why. */
export function parseSkillFile(text: string): SkillParseResult {
  const note = parseNote(text.replace(/^\uFEFF/, ''))
  if (note.frontmatter === null) {
    return { ok: false, name: undefined, problems: ['SKILL.md has no frontmatter (--- block).'] }
  }
  const raw = {
    name: getString(note, 'name'),
    description: scalarOf(note, 'description'),
    when_to_use: scalarOf(note, 'when_to_use'),
  }
  const checked = SkillFrontmatterSchema.safeParse(raw)
  if (!checked.success) {
    return {
      ok: false,
      name: raw.name,
      problems: checked.error.issues.map((issue) => {
        const key = String(issue.path[0] ?? '')
        return key in raw && raw[key as keyof typeof raw] === undefined
          ? `${key} is missing.`
          : describeIssue(issue.path, issue.message)
      }),
    }
  }
  const { name, description, when_to_use: whenToUse } = checked.data
  return {
    ok: true,
    skill: { name, description, whenToUse, body: note.body.trim() },
  }
}
