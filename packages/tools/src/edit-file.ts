import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { z } from 'zod'
import { defineTool, toolError, toolOk } from '@sirus/contracts'
import { applyEdits } from './apply-edits.js'
import { displayPath, errnoCode, resolveInCwd } from './context.js'
import type { CodingToolDeps } from './deps.js'
import { diffStats, unifiedDiff } from './diff.js'

const MAX_DIFF_CHARS = 6_000

export const EditFileInput = z.strictObject({
  path: z.string().min(1),
  edits: z
    .array(
      z.strictObject({
        search: z
          .string()
          .min(1)
          .describe('Exact lines to find; include enough context to be unique'),
        replace: z.string().describe('What to put there; empty deletes the lines'),
      }),
    )
    .min(1)
    .max(50),
})

export function clipDiff(diff: string): string {
  return diff.length <= MAX_DIFF_CHARS ? diff : `${diff.slice(0, MAX_DIFF_CHARS)}\n[diff truncated]`
}

/** Edit a file with search/replace blocks. The original is checkpointed before the write. */
export function createEditFileTool(deps: CodingToolDeps) {
  return defineTool({
    name: 'edit_file',
    description: 'Edit a file with search/replace blocks. Search text must match one place only.',
    inputSchema: EditFileInput,
    tier: 'confirm',
    sideEffects: 'local',
    async run(input, ctx) {
      const path = resolveInCwd(ctx, input.path)
      const original = await readFile(path, 'utf8').catch((error: unknown) => {
        if (errnoCode(error) === 'ENOENT') return undefined
        throw error
      })
      if (original === undefined) {
        return toolError(
          'tool_failed',
          `${input.path} does not exist; use write_file to create it.`,
        )
      }
      const applied = applyEdits(original, input.edits)
      if (!applied.ok) return toolError('validation', applied.message)
      if (applied.content === original) return toolError('validation', 'The edits change nothing.')
      await deps.checkpoints.snapshot(ctx.turnId, path)
      await mkdir(dirname(path), { recursive: true })
      await writeFile(path, applied.content)
      const label = displayPath(deps.workspaceRoots, path)
      const diff = clipDiff(unifiedDiff(label, original, applied.content))
      const fuzzy = applied.strategies.filter((s) => s !== 'exact').length
      const note =
        fuzzy === 0 ? '' : ` (${fuzzy} matched loosely on whitespace or small differences)`
      return toolOk(`Edited ${label}: ${input.edits.length} edit(s)${note}.\n${diff}`, {
        data: { path, strategies: applied.strategies, ...diffStats(original, applied.content) },
      })
    },
  })
}
