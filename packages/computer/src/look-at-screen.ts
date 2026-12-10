import { z } from 'zod'
import { defineTool, toolError, toolOk, type ToolDefinition } from '@sirus/contracts'
import { gatherCandidate } from './awareness/gather.js'
import { helperFailure, resolveFrontmost } from './app-access.js'
import { readBound, type BoundDeps } from './bound-read.js'
import { denyReason, type DenyList } from './deny-list.js'
import { HelperError, type HelperClient } from './helper-client.js'
import type { OcrBox } from './helper-protocol.js'

/** About 1000 tokens: enough to see what is on a screen, small enough for a local model. */
export const MAX_SCREEN_CHARS = 4000
const MIN_OCR_CONFIDENCE = 0.3

export const SCREEN_PERMISSION_MESSAGE =
  'SIRUS cannot read the screen yet: it needs Screen Recording permission. Tell the user to open System Settings > Privacy & Security > Screen & System Audio Recording, turn on "SIRUS Helper" (macOS may have just shown a prompt for it), and then ask again. No restart of any app is needed.'

export interface LookAtScreenDeps {
  readonly helper: HelperClient
  readonly denyList: DenyList
  readonly maxChars?: number
}

/** OCR boxes in reading order: top to bottom in rows, then left to right. */
export function ocrReadingOrder(boxes: readonly OcrBox[]): string {
  const kept = boxes.filter((box) => box.confidence >= MIN_OCR_CONFIDENCE && box.text.trim() !== '')
  const sorted = [...kept].sort((a, b) => {
    const rowA = Math.round(a.frame[1] / 12)
    const rowB = Math.round(b.frame[1] / 12)
    return rowA === rowB ? a.frame[0] - b.frame[0] : rowA - rowB
  })
  return sorted.map((box) => box.text).join('\n')
}

const isScreenPermission = (error: unknown): boolean =>
  error instanceof HelperError && error.helperCode === 'screen_not_trusted'

/** Whether this core session has already made macOS show its Screen Recording prompt. */
interface PromptState {
  prompted: boolean
}

/**
 * Checks first. When access is missing, asks for it once per core session, so macOS shows its
 * prompt and lists the helper; later calls only report that permission is missing.
 */
async function hasScreenAccess(
  helper: HelperClient,
  signal: AbortSignal,
  state: PromptState,
): Promise<boolean> {
  const current = await helper.call('permissions', {}, { signal })
  if (current.screenRecording || state.prompted) return current.screenRecording
  state.prompted = true
  const asked = await helper.call('permissions', { screen: true }, { signal })
  return asked.screenRecording
}

/**
 * `look_at_screen`: what the user is looking at, as text. Read-only and separate from computer
 * control: it needs `screen.enabled`, never asks for app grants, never reads a denied app, and
 * drops secrets from the text. Only OCR of the front window's own pixels is used: the helper is
 * told to capture that one window, so a second window of the same app (a private window behind
 * the front one, say) is never read.
 */
export function createLookAtScreenTool(deps: LookAtScreenDeps): ToolDefinition {
  const bound: BoundDeps = { helper: deps.helper, broker: { denyList: deps.denyList } }
  const promptState: PromptState = { prompted: false }
  return defineTool({
    name: 'look_at_screen',
    description: 'Read the text of the front window as the user sees it. Read-only.',
    inputSchema: z.strictObject({}),
    tier: 'auto',
    sideEffects: 'local',
    async run(_input, ctx) {
      try {
        const app = await resolveFrontmost(bound, ctx.signal)
        const denied = denyReason(app, deps.denyList)
        if (denied !== undefined) {
          return toolOk(`SIRUS does not look at this window: ${denied.reason}. Nothing was read.`)
        }
        if (!(await hasScreenAccess(deps.helper, ctx.signal, promptState))) {
          return toolError('policy_denied', SCREEN_PERMISSION_MESSAGE)
        }
        const ocr = await readBound(bound, app, ctx.signal, () =>
          deps.helper.call('ocr', { pid: app.pid, window: true }, { signal: ctx.signal }),
        )
        const text = ocrReadingOrder(ocr.boxes)
        const seen = await gatherCandidate(
          app,
          { app, axText: [{ text }] },
          { maxChars: deps.maxChars ?? MAX_SCREEN_CHARS },
        )
        const title = seen.windowTitle === undefined ? '' : `\nWindow title: ${seen.windowTitle}`
        const body = seen.text === '' ? 'No readable text found in the window.' : seen.text
        return toolOk(
          `Front app: ${seen.appName}${title}\nText on screen (read by OCR; secrets removed):\n${body}`,
          { untrusted: true },
        )
      } catch (error) {
        if (isScreenPermission(error)) return toolError('policy_denied', SCREEN_PERMISSION_MESSAGE)
        return helperFailure('look at the screen', error)
      }
    },
  })
}
