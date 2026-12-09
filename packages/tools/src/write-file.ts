import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { z } from 'zod'
import { defineTool, toolError, toolOk } from '@sirus/contracts'
import { displayPath, errnoCode, resolveInCwd } from './context.js'
import type { CodingToolDeps } from './deps.js'
import { clipDiff } from './edit-file.js'
import { unifiedDiff } from './diff.js'

/** Overwriting a file longer than this is refused: edit it instead. */
export const OVERWRITE_LINE_LIMIT = 200

export const WriteFileInput = z.strictObject({
  path: z.string().min(1),
  content: z.string().describe('The whole new file'),
})

const lineCount = (text: string): number => (text === '' ? 0 : text.split('\n').length)

/** Create a file, or overwrite a short one. The original is checkpointed first. */
export function createWriteFileTool(deps: CodingToolDeps) {
  return defineTool({
    name: 'write_file',
    description: 'Create a file or overwrite a short one. For long files use edit_file.',
    inputSchema: WriteFileInput,
    tier: 'confirm',
    sideEffects: 'local',
    async run(input, ctx) {
      const path = resolveInCwd(ctx, input.path)
      const label = displayPath(deps.workspaceRoots, path)
      const original = await readFile(path, 'utf8').catch((error: unknown) => {
        const code = errnoCode(error)
        if (code === 'ENOENT') return undefined
        if (code === 'EISDIR') return null
        throw error
      })
      if (original === null) return toolError('validation', `${input.path} is a folder.`)
      if (original !== undefined && lineCount(original) > OVERWRITE_LINE_LIMIT) {
        return toolError(
          'validation',
          `${input.path} has ${lineCount(original)} lines; overwriting is refused above ${OVERWRITE_LINE_LIMIT}. Use edit_file.`,
        )
      }
      await deps.checkpoints.snapshot(ctx.turnId, path)
      await mkdir(dirname(path), { recursive: true })
      await writeFile(path, input.content)
      if (original === undefined) {
        return toolOk(`Created ${label} (${lineCount(input.content)} lines).`, {
          data: { path, created: true },
        })
      }
      const diff = clipDiff(unifiedDiff(label, original, input.content))
      return toolOk(`Overwrote ${label}.\n${diff === '' ? '(no change)' : diff}`, {
        data: { path, created: false },
      })
    },
  })
}
