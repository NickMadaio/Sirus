import { toolError, type ToolContext, type ToolResult } from '@sirus/contracts'
import { z } from 'zod'
import { type Intent } from './app-permissions.js'
import { requireAppAccess, resolveFrontmost, helperFailure, type FrontApp } from './app-access.js'
import { assertStillFront } from './bound-read.js'
import { type ComputerRuntime } from './computer-runtime.js'
import { FrameSchema } from './helper-protocol.js'

const Node = z.number().int().positive()

export const SnapshotInput = z.strictObject({
  full: z.boolean().optional().describe('Send the whole screen instead of only what changed'),
})
export const LookInput = z.strictObject({
  mode: z.enum(['ocr', 'screenshot']).describe('ocr reads text; screenshot needs a vision model'),
  region: FrameSchema.optional().describe('[x, y, width, height] to look at'),
})
export const ClickInput = z
  .strictObject({
    n: Node.optional().describe('Node number from the last snapshot'),
    box: Node.optional().describe('OCR box number (b3 is 3) from computer_look'),
  })
  .refine((input) => (input.n === undefined) !== (input.box === undefined), {
    error: 'give exactly one of n or box',
  })
export const TypeInput = z.strictObject({
  n: Node.describe('Text field node number from the last snapshot'),
  text: z.string().min(1).max(20_000),
})
export const KeyInput = z.strictObject({
  key: z.string().min(1).max(64).describe('For example tab, escape, cmd+a'),
})
export const ScrollInput = z.strictObject({
  n: Node.optional(),
  dx: z.number().optional(),
  dy: z.number().optional().describe('Negative scrolls down'),
})
export const OpenAppInput = z.strictObject({ app: z.string().min(1).max(200) })
export const OpenUrlInput = z.strictObject({
  url: z
    .url()
    .refine((value) => /^https?:\/\//i.test(value), { error: 'only http and https links' }),
})
export const ClipboardSetInput = z.strictObject({ text: z.string().max(200_000) })
export const PasteInput = z.strictObject({})
export const WaitInput = z.strictObject({ ms: z.number().int().min(50).max(10_000) })

/** Whether a tool only looks (`read`), changes things (`act`), or touches no app (`none`). */
export type ToolIntent = Intent | 'none'

export const COMPUTER_TOOL_INTENTS: Readonly<Record<string, ToolIntent>> = Object.freeze({
  computer_snapshot: 'read',
  computer_look: 'read',
  computer_wait: 'none',
  computer_click: 'act',
  computer_type: 'act',
  computer_key: 'act',
  computer_scroll: 'act',
  computer_paste: 'act',
  // These change state but have no frontmost app to grant, so they are not per-app gated.
  computer_open_app: 'act',
  computer_open_url: 'act',
  computer_clipboard_set: 'act',
})

/**
 * Whether a tool call changes something for the user's request: every tool declared `act` in
 * `COMPUTER_TOOL_INTENTS` except opening an app, which only gets an app in front. A tool that is
 * not declared there counts as not changing anything, and a test keeps every tool declared.
 */
export function changesApps(toolName: string): boolean {
  return COMPUTER_TOOL_INTENTS[toolName] === 'act' && toolName !== 'computer_open_app'
}

/** The tools that cannot change anything, for a session limited to looking. */
export function readOnlyTools<T extends { readonly spec: { readonly name: string } }>(
  tools: readonly T[],
): readonly T[] {
  return tools.filter((tool) => {
    const intent = COMPUTER_TOOL_INTENTS[tool.spec.name]
    return intent === 'read' || intent === 'none'
  })
}

/**
 * The shared prologue of every tool that touches an app: find the frontmost app, check the deny
 * list and grants (asking the user the first time), confirm it is still frontmost once the
 * approval is done, then run `body`. A one-time grant is spent when it is relied on, before
 * anything is read. Actions run one at a time. Helper failures become tool errors.
 */
export function withApp(
  runtime: ComputerRuntime,
  intent: Intent,
  action: string,
  ctx: ToolContext,
  body: (app: FrontApp) => Promise<ToolResult<never> | ToolResult>,
): Promise<ToolResult> {
  const job = async (): Promise<ToolResult> => {
    const { deps } = runtime
    try {
      const app = await resolveFrontmost(deps, ctx.signal)
      const gate = await requireAppAccess(deps, app, intent, ctx)
      if (!gate.allowed) return gate.result
      // Approval can take minutes; the user may have switched apps since.
      await assertStillFront(deps, app, ctx.signal)
      return await body(app)
    } catch (error) {
      return helperFailure(action, error)
    }
  }
  return intent === 'act' ? runtime.actions.run(job) : job()
}

export function noSnapshot(): ToolResult<never> {
  return toolError(
    'validation',
    'Take a snapshot first with computer_snapshot, then use its numbers.',
  )
}
