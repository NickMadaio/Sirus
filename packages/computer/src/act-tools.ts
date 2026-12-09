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
import type { FrontApp } from './app-access.js'
import { assertStillFront, checkFollowUp } from './bound-read.js'
import { HelperError } from './helper-client.js'
import type { ActParams } from './helper-protocol.js'
import { renderNode, type ObservedNode } from './observation.js'
import { takeSnapshot } from './observe.js'
import type { ActionDescription } from './sensitive-actions.js'

const FAIL_HINT = 'If this keeps failing, try computer_look to read the screen.'

const CHANGED =
  'The screen has changed since the last snapshot. Take a new one with computer_snapshot.'

/** The node (or OCR box) from the last look at `source`, if fresh and in the same app. */
function findSeen(
  runtime: ComputerRuntime,
  app: FrontApp,
  source: 'ax' | 'ocr',
  matches: (node: ObservedNode) => boolean,
  missing: string,
): ObservedNode | ToolResult<never> {
  const seen = runtime.memory.get(source)
  if (seen === undefined) {
    return source === 'ax'
      ? noSnapshot()
      : toolError('validation', 'Read the screen first with computer_look (mode ocr).')
  }
  const age = runtime.deps.clock.now() - seen.at
  const before = seen.observation.app
  if (
    before.bundleId !== app.bundleId ||
    (before.pid !== undefined && before.pid !== app.pid) ||
    age > (runtime.deps.staleAfterMs ?? DEFAULT_STALE_MS)
  ) {
    return toolError('validation', CHANGED)
  }
  return seen.observation.nodes.find(matches) ?? toolError('validation', missing)
}

function findNode(
  runtime: ComputerRuntime,
  app: FrontApp,
  n: number,
): ObservedNode | ToolResult<never> {
  return findSeen(
    runtime,
    app,
    'ax',
    (node) => node.n === n,
    `There is no control [${String(n)}] in the last snapshot.`,
  )
}

function findBox(
  runtime: ComputerRuntime,
  app: FrontApp,
  box: number,
): ObservedNode | ToolResult<never> {
  return findSeen(
    runtime,
    app,
    'ocr',
    (node) => node.box === box,
    `There is no OCR box b${String(box)}.`,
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

const STALE_NODE = 'stale_node'
const APP_CHANGED = 'app_changed'
const NOT_ACTED = 'Another app came to the front just before the action. Nothing was done.'

function actFailure(error: unknown): ToolResult<never> | undefined {
  if (error instanceof HelperError && error.helperCode === STALE_NODE) {
    return toolError('validation', CHANGED)
  }
  if (error instanceof HelperError && error.helperCode === APP_CHANGED) {
    return toolError('validation', NOT_ACTED)
  }
  return undefined
}

/** Observe after an action only if the same, still-allowed app is in front. */
async function observeAfter(
  runtime: ComputerRuntime,
  app: FrontApp,
  signal: AbortSignal,
): Promise<string | undefined> {
  const follow = await checkFollowUp(runtime.deps, app, signal).catch(() => undefined)
  if (follow === undefined) return undefined
  if (!follow.ok) return `The action switched to ${follow.now}; not observed.`
  const after = await takeSnapshot(runtime, app, false, signal).catch(() => undefined)
  return after?.text
}

/** Check the sensitive-action rule, do the action, then show what changed. */
async function perform(
  runtime: ComputerRuntime,
  app: FrontApp,
  step: Step,
  ctx: ToolContext,
): Promise<ToolResult> {
  const { deps, memory } = runtime
  const blocked = await confirmIfSensitive(deps, { ...step.description, app }, ctx)
  if (blocked !== undefined) return blocked
  // The user may have taken minutes to answer, and may have moved to another app since.
  await assertStillFront(deps, app, ctx.signal)
  let outcome
  try {
    // The helper re-checks the frontmost pid at the moment of acting (closes the last race).
    const params = { ...step.params, pid: app.pid }
    outcome = await deps.helper.call('act', params, { signal: ctx.signal })
  } catch (error) {
    const known = actFailure(error)
    if (known !== undefined) return known
    throw error
  }
  if (!outcome.ok) {
    memory.setActionFailed(true)
    return toolError(
      'tool_failed',
      `${step.label} did not work${outcome.message === undefined ? '' : `: ${outcome.message}`}. ${FAIL_HINT}`,
    )
  }
  memory.setActionFailed(false)
  await deps.sleep(deps.settleMs ?? DEFAULT_SETTLE_MS)
  const after = await observeAfter(runtime, app, ctx.signal)
  return toolOk(after === undefined ? `${step.label}.` : `${step.label}.\n${after}`, {
    untrusted: true,
  })
}

/** What the classifier gets to see of a clicked control: every text it carries. */
function clickNode(node: ObservedNode): NonNullable<ActionDescription['node']> {
  const isOcr = node.role === 'OCRText'
  return {
    ...(isOcr ? {} : { role: node.role }),
    title: node.title ?? node.label,
    ...(node.description === undefined ? {} : { description: node.description }),
    ...(node.value === undefined ? {} : { value: node.value }),
    ...(node.roleDescription === undefined ? {} : { roleDescription: node.roleDescription }),
    ...(node.text === undefined ? {} : { text: node.text }),
  }
}

/**
 * The clipboard text, but only if it is still what SIRUS put there. Anything else (the user
 * copied something since, or SIRUS never set it) is unknown and makes the paste ask.
 */
async function knownClipboard(
  runtime: ComputerRuntime,
  signal: AbortSignal,
): Promise<string | undefined> {
  const set = runtime.clipboard.get()
  if (set === undefined) return undefined
  const current = await runtime.deps.helper.call('clipboard_get', {}, { signal })
  return current.text === set ? set : undefined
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
          ? findBox(runtime, app, input.box ?? 0)
          : findNode(runtime, app, input.n ?? 0)
        if (isFailure(node)) return node
        const handle = viaBox ? { at: centre(node) } : { n: node.n ?? 0 }
        return perform(
          runtime,
          app,
          {
            description: {
              kind: 'click',
              node: clickNode(node),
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
      withApp(runtime, 'act', 'paste', ctx, async (app) => {
        const text = await knownClipboard(runtime, ctx.signal)
        return perform(
          runtime,
          app,
          {
            description: { kind: 'paste', ...(text === undefined ? {} : { text }) },
            params: { kind: 'key', key: 'cmd+v' },
            label: 'Pasted the clipboard',
          },
          ctx,
        )
      }),
  })

  return [click, type, key, scroll, paste] as readonly ToolDefinition[]
}
