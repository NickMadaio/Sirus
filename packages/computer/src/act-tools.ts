import {
  defineTool,
  toolError,
  toolOk,
  type ToolContext,
  type ToolDefinition,
  type ToolResult,
} from '@sirus/contracts'
import { confirmIfSensitive } from './app-access.js'
import {
  ClickInput,
  KeyInput,
  PasteInput,
  ScrollInput,
  TypeInput,
  noSnapshot,
  withApp,
} from './computer-tools.js'
import { DEFAULT_SETTLE_MS, DEFAULT_STALE_MS, type ComputerRuntime } from './computer-runtime.js'
import type { AppRef } from './deny-list.js'
import type { ActParams } from './helper-protocol.js'
import { renderNode, type ObservedNode } from './observation.js'
import { takeSnapshot } from './observe.js'
import type { ActionDescription } from './sensitive-actions.js'

const FAIL_HINT = 'If this keeps failing, try computer_look to read the screen.'

/** The numbered node from the last snapshot, if it is still fresh and in the same app. */
function findNode(
  runtime: ComputerRuntime,
  app: AppRef,
  n: number,
): ObservedNode | ToolResult<never> {
  const seen = runtime.memory.get('ax')
  if (seen === undefined) return noSnapshot()
  const age = runtime.deps.clock.now() - seen.at
  if (
    seen.observation.app.bundleId !== app.bundleId ||
    age > (runtime.deps.staleAfterMs ?? DEFAULT_STALE_MS)
  ) {
    return toolError(
      'validation',
      'The screen has changed since the last snapshot. Take a new one with computer_snapshot.',
    )
  }
  return (
    seen.observation.nodes.find((node) => node.n === n) ??
    toolError('validation', `There is no control [${String(n)}] in the last snapshot.`)
  )
}

function isFailure(value: ObservedNode | ToolResult<never>): value is ToolResult<never> {
  return 'ok' in value
}

interface Step {
  readonly description: Omit<ActionDescription, 'app'>
  readonly params: ActParams
  readonly label: string
}

/** Check the sensitive-action rule, do the action, then show what changed. */
async function perform(
  runtime: ComputerRuntime,
  app: AppRef,
  step: Step,
  ctx: ToolContext,
): Promise<ToolResult> {
  const { deps, memory } = runtime
  const blocked = await confirmIfSensitive(deps, { ...step.description, app }, ctx)
  if (blocked !== undefined) return blocked
  const outcome = await deps.helper.call('act', step.params)
  if (!outcome.ok) {
    memory.setActionFailed(true)
    return toolError(
      'tool_failed',
      `${step.label} did not work${outcome.message === undefined ? '' : `: ${outcome.message}`}. ${FAIL_HINT}`,
    )
  }
  memory.setActionFailed(false)
  await deps.sleep(deps.settleMs ?? DEFAULT_SETTLE_MS)
  const after = await takeSnapshot(runtime, app, false).catch(() => undefined)
  return toolOk(after === undefined ? `${step.label}.` : `${step.label}.\n${after.text}`, {
    untrusted: true,
  })
}

function centre(node: ObservedNode): [number, number] {
  const [x, y, w, h] = node.frame
  return [Math.round(x + w / 2), Math.round(y + h / 2)]
}

export function createActTools(runtime: ComputerRuntime): readonly ToolDefinition[] {
  const click = defineTool({
    name: 'computer_click',
    description:
      'Click a control by its number from computer_snapshot, or an OCR box from computer_look. Sends, deletes and payments ask the user.',
    inputSchema: ClickInput,
    tier: 'auto',
    sideEffects: 'local',
    run: (input, ctx) =>
      withApp(runtime, 'act', 'click', ctx, async (app) => {
        const viaBox = input.box !== undefined
        const node = viaBox
          ? findBox(runtime, input.box ?? 0)
          : findNode(runtime, app, input.n ?? 0)
        if (isFailure(node)) return node
        const handle = viaBox ? { at: centre(node) } : { n: node.n ?? 0 }
        return perform(
          runtime,
          app,
          {
            description: {
              kind: 'click',
              node: { title: node.label, ...(node.role === 'OCRText' ? {} : { role: node.role }) },
            },
            params: { kind: 'click', ...handle },
            label: `Clicked ${renderNode(node)}`,
          },
          ctx,
        )
      }),
  })

  const type = defineTool({
    name: 'computer_type',
    description: 'Type text into a text field by its number from computer_snapshot.',
    inputSchema: TypeInput,
    tier: 'auto',
    sideEffects: 'local',
    run: (input, ctx) =>
      withApp(runtime, 'act', 'type', ctx, async (app) => {
        const node = findNode(runtime, app, input.n)
        if (isFailure(node)) return node
        return perform(
          runtime,
          app,
          {
            description: {
              kind: 'type',
              text: input.text,
              node: { role: node.role, title: node.label },
            },
            params: { kind: 'type', n: input.n, text: input.text },
            label: `Typed ${String(input.text.length)} characters into ${renderNode(node)}`,
          },
          ctx,
        )
      }),
  })

  const key = defineTool({
    name: 'computer_key',
    description:
      'Press a key or combination such as tab, escape or cmd+a. Return and cmd+return ask the user.',
    inputSchema: KeyInput,
    tier: 'auto',
    sideEffects: 'local',
    run: (input, ctx) =>
      withApp(runtime, 'act', 'press a key', ctx, (app) =>
        perform(
          runtime,
          app,
          {
            description: { kind: 'key', key: input.key },
            params: { kind: 'key', key: input.key },
            label: `Pressed ${input.key}`,
          },
          ctx,
        ),
      ),
  })

  const scroll = defineTool({
    name: 'computer_scroll',
    description: 'Scroll the window, or one control by its number. dy is negative to go down.',
    inputSchema: ScrollInput,
    tier: 'auto',
    sideEffects: 'local',
    run: (input, ctx) =>
      withApp(runtime, 'act', 'scroll', ctx, async (app) => {
        if (input.n !== undefined) {
          const node = findNode(runtime, app, input.n)
          if (isFailure(node)) return node
        }
        const params: ActParams = {
          kind: 'scroll',
          ...(input.n === undefined ? {} : { n: input.n }),
          ...(input.dx === undefined ? {} : { dx: input.dx }),
          ...(input.dy === undefined ? {} : { dy: input.dy }),
        }
        return perform(
          runtime,
          app,
          { description: { kind: 'scroll' }, params, label: 'Scrolled' },
          ctx,
        )
      }),
  })

  const paste = defineTool({
    name: 'computer_paste',
    description: 'Paste the clipboard into the focused field (use computer_clipboard_set first).',
    inputSchema: PasteInput,
    tier: 'auto',
    sideEffects: 'local',
    run: (_input, ctx) =>
      withApp(runtime, 'act', 'paste', ctx, (app) =>
        perform(
          runtime,
          app,
          {
            description: { kind: 'paste' },
            params: { kind: 'key', key: 'cmd+v' },
            label: 'Pasted the clipboard',
          },
          ctx,
        ),
      ),
  })

  return [click, type, key, scroll, paste] as readonly ToolDefinition[]
}

function findBox(runtime: ComputerRuntime, box: number): ObservedNode | ToolResult<never> {
  const seen = runtime.memory.get('ocr')
  if (seen === undefined)
    return toolError('validation', 'Read the screen first with computer_look (mode ocr).')
  return (
    seen.observation.nodes.find((node) => node.box === box) ??
    toolError('validation', `There is no OCR box b${String(box)}.`)
  )
}
