import { realpath } from 'node:fs/promises'
import { relative, sep, join } from 'node:path'
import { z } from 'zod'
import { defineTool, toolOk, type ToolDefinition } from '@sirus/contracts'
import { failed, notAvailable, runChecked, type OsAwarenessDeps } from './deps.js'

export const MAX_FOUND_FILES = 30

export const FindFilesInput = z.strictObject({
  query: z.string().trim().min(1).max(200).describe('Part of the file name, or words in it'),
  where: z
    .enum(['name', 'content'])
    .default('name')
    .describe('Match the file name (default) or the text inside files'),
})

/** Spotlight's query language: quote the text and escape the two characters that end it. */
function contentQuery(text: string): string {
  const safe = text.replaceAll('\\', '\\\\').replaceAll('"', '\\"')
  return `kMDItemTextContent == "${safe}"cd`
}

function mdfindArgs(root: string, input: z.output<typeof FindFilesInput>): readonly string[] {
  return input.where === 'content'
    ? ['-onlyin', root, contentQuery(input.query)]
    : ['-onlyin', root, '-name', input.query]
}

const inside = (path: string, folder: string): boolean =>
  path === folder || path.startsWith(`${folder}${sep}`)

/** Whether a hit is one SIRUS lists: not in the data or Library folders, no dot-folder on the way. */
export function isListable(path: string, root: string, deps: OsAwarenessDeps): boolean {
  if (!inside(path, root)) return false
  if (deps.dataDir !== undefined && inside(path, deps.dataDir)) return false
  if (inside(path, join(deps.homeDir, 'Library'))) return false
  return !relative(root, path)
    .split(sep)
    .some((part) => part.startsWith('.'))
}

/** The real path of a folder (symlinks resolved, as Spotlight reports it); as given when it can't be. */
const resolved = (path: string): Promise<string> => realpath(path).catch(() => path)

/** Hits from one root: real paths only, one per entry, none with a line break in its name. */
async function searchRoot(
  deps: OsAwarenessDeps,
  root: string,
  input: z.output<typeof FindFilesInput>,
  signal: AbortSignal,
): Promise<readonly string[]> {
  const out = await runChecked(deps, 'mdfind', ['-0', ...mdfindArgs(root, input)], signal)
  return out
    .split('\0')
    .filter((path) => path !== '' && !/[\r\n]/.test(path) && isListable(path, root, deps))
}

export function createFindFilesTool(deps: OsAwarenessDeps): ToolDefinition {
  return defineTool({
    name: 'find_files',
    description: 'Find files by name or contents with Spotlight. Returns paths only.',
    inputSchema: FindFilesInput,
    tier: 'auto',
    sideEffects: 'none',
    async run(input, ctx) {
      if (deps.platform !== 'darwin') return notAvailable()
      try {
        const roots = await Promise.all((deps.searchRoots ?? [deps.homeDir]).map(resolved))
        const listDeps = {
          ...deps,
          homeDir: await resolved(deps.homeDir),
          ...(deps.dataDir === undefined ? {} : { dataDir: await resolved(deps.dataDir) }),
        }
        const found = []
        for (const root of [...new Set(roots)]) {
          found.push(...(await searchRoot(listDeps, root, input, ctx.signal)))
        }
        const hits = [...new Set(found)]
        const shown = hits.slice(0, MAX_FOUND_FILES)
        if (shown.length === 0) return toolOk('No matching files.')
        const more = hits.length - shown.length
        const tail = more > 0 ? `\n(${String(more)} more; use a more specific query)` : ''
        return toolOk(shown.join('\n') + tail, { untrusted: true, data: { paths: shown } })
      } catch (error) {
        return failed('search for files', error)
      }
    },
  })
}
