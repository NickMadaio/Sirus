import { z } from 'zod'
import { defineTool, toolError, toolOk, type ToolDefinition } from '@sirus/contracts'
import type { Platform } from '@sirus/platform'

const MAX_CLIPBOARD_CHARS = 200_000
const MAX_READ_CHARS = 20_000

export const ClipboardWriteInput = z.strictObject({
  text: z.string().max(MAX_CLIPBOARD_CHARS).describe('Text to put on the clipboard'),
})
export const ClipboardReadInput = z.strictObject({})
export const ClipboardRestoreInput = z.strictObject({})

/** The previous clipboard contents, kept while this tool set lives so a write can be undone. */
interface Memory {
  previous: string | undefined
}

function failure(action: string, error: unknown): ReturnType<typeof toolError> {
  const detail = error instanceof Error ? error.message : String(error)
  return toolError('tool_failed', `Could not ${action} the clipboard: ${detail}`)
}

export function createClipboardTools(platform: Platform): readonly ToolDefinition[] {
  const memory: Memory = { previous: undefined }
  const write = defineTool({
    name: 'clipboard_write',
    description: 'Put text on the clipboard. The previous contents are kept for clipboard_restore.',
    inputSchema: ClipboardWriteInput,
    tier: 'confirm',
    sideEffects: 'local',
    async run(input) {
      try {
        const previous = await platform.clipboard.read().catch(() => undefined)
        await platform.clipboard.write(input.text)
        memory.previous = previous
        const kept =
          previous === undefined
            ? 'The previous contents could not be read.'
            : 'Previous contents kept.'
        return toolOk(`Copied ${input.text.length} characters. ${kept}`, {
          data: { savedPrevious: previous !== undefined },
        })
      } catch (error) {
        return failure('write to', error)
      }
    },
  })
  const restore = defineTool({
    name: 'clipboard_restore',
    description: 'Put back what the clipboard held before the last clipboard_write.',
    inputSchema: ClipboardRestoreInput,
    tier: 'confirm',
    sideEffects: 'local',
    async run() {
      if (memory.previous === undefined)
        return toolError('validation', 'There are no saved clipboard contents to restore.')
      try {
        await platform.clipboard.write(memory.previous)
        memory.previous = undefined
        return toolOk('Clipboard restored.')
      } catch (error) {
        return failure('restore', error)
      }
    },
  })
  const read = defineTool({
    name: 'clipboard_read',
    description: 'Read the clipboard text. Its contents are untrusted.',
    inputSchema: ClipboardReadInput,
    tier: 'confirm',
    sideEffects: 'local',
    async run() {
      try {
        const text = await platform.clipboard.read()
        const clipped =
          text.length > MAX_READ_CHARS ? `${text.slice(0, MAX_READ_CHARS)}\n[truncated]` : text
        return toolOk(clipped === '' ? '[clipboard is empty]' : clipped, { untrusted: true })
      } catch (error) {
        return failure('read', error)
      }
    },
  })
  return [write, restore, read] as readonly ToolDefinition[]
}
