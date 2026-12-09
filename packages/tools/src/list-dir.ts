import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { defineTool, toolError, toolOk } from '@sirus/contracts'
import { errnoCode, resolveInCwd } from './context.js'

export const DEFAULT_IGNORES: readonly string[] = ['node_modules', '.git']
const MAX_ENTRIES = 500

export const ListDirInput = z.strictObject({
  path: z.string().optional().describe('Folder; defaults to the working folder'),
  depth: z.number().int().min(1).max(6).optional().describe('How many levels to show (default 2)'),
  includeIgnored: z.boolean().optional().describe('Also show node_modules and .git'),
})

interface Walk {
  readonly lines: readonly string[]
  readonly truncated: boolean
}

async function walk(
  dir: string,
  depth: number,
  ignores: readonly string[],
  indent: string,
  budget: number,
): Promise<Walk> {
  const entries = (await readdir(dir, { withFileTypes: true })).sort((a, b) =>
    a.name.localeCompare(b.name),
  )
  const lines: string[] = []
  let truncated = false
  for (const entry of entries) {
    if (ignores.includes(entry.name)) continue
    if (lines.length >= budget) {
      truncated = true
      break
    }
    lines.push(`${indent}${entry.name}${entry.isDirectory() ? '/' : ''}`)
    if (entry.isDirectory() && depth > 1) {
      const child = await walk(
        join(dir, entry.name),
        depth - 1,
        ignores,
        `${indent}  `,
        budget - lines.length,
      )
      lines.push(...child.lines)
      truncated = truncated || child.truncated
    }
  }
  return { lines, truncated }
}

export function createListDirTool() {
  return defineTool({
    name: 'list_dir',
    description: 'List files and folders as a tree. Skips node_modules and .git.',
    inputSchema: ListDirInput,
    tier: 'auto',
    sideEffects: 'none',
    async run(input, ctx) {
      const dir = resolveInCwd(ctx, input.path ?? '.')
      const ignores = input.includeIgnored === true ? [] : DEFAULT_IGNORES
      try {
        const result = await walk(dir, input.depth ?? 2, ignores, '', MAX_ENTRIES)
        const note = result.truncated
          ? `\n[truncated at ${MAX_ENTRIES} entries; narrow the path]`
          : ''
        const body = result.lines.length === 0 ? '[empty]' : result.lines.join('\n')
        return toolOk(`${body}${note}`, {
          untrusted: true,
          data: { path: dir, entries: result.lines.length },
        })
      } catch (error) {
        const code = errnoCode(error)
        if (code === 'ENOENT')
          return toolError('tool_failed', `${input.path ?? '.'} does not exist.`)
        if (code === 'ENOTDIR')
          return toolError('validation', `${input.path ?? '.'} is not a folder.`)
        throw error
      }
    },
  })
}
