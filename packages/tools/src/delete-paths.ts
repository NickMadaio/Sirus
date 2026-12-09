import { stat } from 'node:fs/promises'
import { z } from 'zod'
import { defineTool, toolError, toolOk } from '@sirus/contracts'
import { approvedItemsOf, displayPath, resolveInCwd } from './context.js'
import type { CodingToolDeps } from './deps.js'
import { moveToTrash, trashBatchDir, trashTarget } from './trash.js'

export const DeletePathsInput = z.strictObject({
  paths: z.array(z.string().min(1)).min(1).max(100).describe('Files or folders to delete'),
})

interface Outcome {
  readonly path: string
  readonly status: 'deleted' | 'skipped' | 'missing'
  readonly note: string
}

/**
 * Delete by moving to `<appData>/trash/<time>/`, never `rm`. Each deletion is recorded in the
 * checkpoint store, so `undo` brings it back.
 *
 * Per-item approval: when the context carries `approvedItems`, only those paths are deleted and
 * the rest are skipped. When it does not, the loop must already have filtered `paths` down to
 * the approved ones (a partial verdict rewrites the call) before running this tool.
 */
export function createDeletePathsTool(deps: CodingToolDeps) {
  return defineTool({
    name: 'delete_paths',
    description: 'Delete files or folders by moving them to the trash. Can be undone.',
    inputSchema: DeletePathsInput,
    tier: 'confirm',
    sideEffects: 'local',
    async run(input, ctx) {
      const approved = approvedItemsOf(ctx)
      const approvedSet =
        approved === undefined ? undefined : new Set(approved.map((p) => resolveInCwd(ctx, p)))
      const batch = trashBatchDir(deps.platform.appDataDir(), deps.clock.now())
      const outcomes: Outcome[] = []
      for (const [index, raw] of input.paths.entries()) {
        const path = resolveInCwd(ctx, raw)
        const label = displayPath(deps.workspaceRoots, path)
        if (approvedSet !== undefined && !approvedSet.has(path)) {
          outcomes.push({ path, status: 'skipped', note: `${label}: skipped (not approved)` })
          continue
        }
        if (
          !(await stat(path).then(
            () => true,
            () => false,
          ))
        ) {
          outcomes.push({ path, status: 'missing', note: `${label}: not found` })
          continue
        }
        const target = trashTarget(batch, index, path)
        await deps.checkpoints.snapshotDelete(ctx.turnId, path, target)
        await moveToTrash(path, target)
        outcomes.push({ path, status: 'deleted', note: `${label}: moved to trash` })
      }
      const deleted = outcomes.filter((o) => o.status === 'deleted')
      const summary = outcomes.map((o) => o.note).join('\n')
      if (deleted.length === 0) {
        const denied = outcomes.some((o) => o.status === 'skipped')
        return toolError(
          denied ? 'policy_denied' : 'tool_failed',
          `Nothing was deleted.\n${summary}`,
        )
      }
      return toolOk(`Deleted ${deleted.length} of ${outcomes.length}.\n${summary}`, {
        data: { deleted: deleted.map((o) => o.path), trash: batch },
      })
    },
  })
}
