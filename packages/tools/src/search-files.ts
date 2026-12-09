import { readdir, readFile, stat } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'
import { z } from 'zod'
import { defineTool, toolError, toolOk, type ToolResult } from '@sirus/contracts'
import type { Platform } from '@sirus/platform'
import { resolveInCwd } from './context.js'
import { DEFAULT_IGNORES } from './list-dir.js'
import { matchesGlob } from './glob.js'
import { looksBinary } from './read-file.js'

const DEFAULT_MAX_RESULTS = 100
const MAX_FILE_BYTES = 1_000_000
const MAX_LINE_CHARS = 300

export const SearchFilesInput = z.strictObject({
  pattern: z.string().min(1).describe('Regular expression, or plain text when literal is true'),
  path: z.string().optional().describe('Folder or file to search; defaults to the working folder'),
  literal: z.boolean().optional().describe('Treat pattern as plain text'),
  ignoreCase: z.boolean().optional(),
  glob: z.string().optional().describe('Only files matching this glob, e.g. *.ts'),
  maxResults: z.number().int().min(1).max(1000).optional(),
})

type Input = z.infer<typeof SearchFilesInput>

export interface Hit {
  readonly file: string
  readonly line: number
  readonly text: string
}

const clip = (text: string): string =>
  text.length > MAX_LINE_CHARS ? `${text.slice(0, MAX_LINE_CHARS)}...` : text

async function* walkFiles(
  root: string,
  dir: string,
  glob: string | undefined,
): AsyncGenerator<string> {
  const entries = (await readdir(dir, { withFileTypes: true })).sort((a, b) =>
    a.name.localeCompare(b.name),
  )
  for (const entry of entries) {
    if (DEFAULT_IGNORES.includes(entry.name)) continue
    const full = join(dir, entry.name)
    if (entry.isDirectory()) yield* walkFiles(root, full, glob)
    else if (entry.isFile()) {
      const rel = relative(root, full).split(sep).join('/')
      if (glob === undefined || matchesGlob(glob, rel)) yield full
    }
  }
}

function buildRegExp(input: Input): RegExp | string {
  const source =
    input.literal === true ? input.pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') : input.pattern
  try {
    return new RegExp(source, input.ignoreCase === true ? 'i' : '')
  } catch {
    return `Invalid regular expression: ${input.pattern}`
  }
}

async function searchFile(file: string, regex: RegExp, limit: number): Promise<readonly Hit[]> {
  const info = await stat(file)
  if (info.size > MAX_FILE_BYTES) return []
  const bytes = await readFile(file)
  if (looksBinary(bytes)) return []
  const hits: Hit[] = []
  const lines = bytes.toString('utf8').split('\n')
  for (const [index, line] of lines.entries()) {
    if (regex.test(line)) hits.push({ file, line: index + 1, text: clip(line.replace(/\r$/, '')) })
    if (hits.length >= limit) break
  }
  return hits
}

async function* oneFile(file: string): AsyncGenerator<string> {
  yield await Promise.resolve(file)
}

export async function searchWithNode(
  root: string,
  regex: RegExp,
  input: Input,
  limit: number,
): Promise<readonly Hit[]> {
  const info = await stat(root)
  const files = info.isDirectory() ? walkFiles(root, root, input.glob) : oneFile(root)
  const hits: Hit[] = []
  for await (const file of files) {
    hits.push(...(await searchFile(file, regex, limit - hits.length)))
    if (hits.length >= limit) break
  }
  return hits
}

function parseRgOutput(stdout: string, limit: number): readonly Hit[] {
  const hits: Hit[] = []
  for (const row of stdout.split('\n')) {
    const match = /^(.*?):(\d+):(.*)$/.exec(row)
    if (match === null) continue
    hits.push({ file: match[1] ?? '', line: Number(match[2]), text: clip(match[3] ?? '') })
    if (hits.length >= limit) break
  }
  return hits
}

async function searchWithRipgrep(
  platform: Platform,
  root: string,
  input: Input,
  limit: number,
  signal: AbortSignal,
): Promise<readonly Hit[] | undefined> {
  const args = [
    '--line-number',
    '--no-heading',
    '--color=never',
    '--with-filename',
    '--max-columns=500',
  ]
  if (input.literal === true) args.push('--fixed-strings')
  if (input.ignoreCase === true) args.push('--ignore-case')
  if (input.glob !== undefined) args.push('--glob', input.glob)
  args.push('--glob', '!node_modules', '--glob', '!.git', '-e', input.pattern, '--', root)
  try {
    const result = await platform.exec('rg', args, { timeoutMs: 20_000, signal })
    if (result.code === 0) return parseRgOutput(result.stdout, limit)
    return result.code === 1 ? [] : undefined
  } catch {
    return undefined
  }
}

function render(hits: readonly Hit[], limit: number, base: string): string {
  if (hits.length === 0) return 'No matches.'
  const rows = hits.map((hit) => `${relative(base, hit.file) || hit.file}:${hit.line}: ${hit.text}`)
  const note =
    hits.length >= limit ? `\n[stopped at ${limit} results; narrow the pattern or path]` : ''
  return rows.join('\n') + note
}

export function createSearchFilesTool(platform: Platform) {
  return defineTool({
    name: 'search_files',
    description: 'Search file contents for a regex or text. Returns path:line: text.',
    inputSchema: SearchFilesInput,
    tier: 'auto',
    sideEffects: 'none',
    async run(input, ctx): Promise<ToolResult<{ matches: number }>> {
      const regex = buildRegExp(input)
      if (typeof regex === 'string') return toolError('validation', regex)
      const root = resolveInCwd(ctx, input.path ?? '.')
      const limit = input.maxResults ?? DEFAULT_MAX_RESULTS
      try {
        const viaRg = await searchWithRipgrep(platform, root, input, limit, ctx.signal)
        const hits = viaRg ?? (await searchWithNode(root, regex, input, limit))
        return toolOk(render(hits, limit, ctx.cwd), {
          untrusted: true,
          data: { matches: hits.length },
        })
      } catch {
        return toolError(
          'tool_failed',
          `${input.path ?? '.'} cannot be searched (missing or unreadable).`,
        )
      }
    },
  })
}
