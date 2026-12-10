import {
  createFixedClock,
  type Ask,
  type AskResponse,
  type ApprovalRequest,
  type ToolContext,
  type ToolDefinition,
  type ToolResult,
  createMemoryTraceSink,
} from '@sirus/contracts'
import { createComputerTools } from '../create-computer-tools.js'
import { DEFAULT_DENY_LIST } from '../deny-list.js'
import { createAppBroker, createGrantStore, type GrantStore } from '../grant-store.js'
import type { HelperClient } from '../helper-client.js'
import type { SnapshotNode, HelperMethod, HelperParams, HelperResult } from '../helper-protocol.js'

export interface Call {
  readonly method: string
  readonly params: unknown
  readonly options?: { readonly signal?: AbortSignal; readonly timeoutMs?: number }
}

export interface KitOptions {
  readonly hasVision?: boolean
  /** Decide each approval card: the item ids to approve and the scope. */
  readonly answer?: (request: ApprovalRequest) => {
    approve: readonly string[]
    scope?: 'once' | 'always'
  }
  readonly clockStepMs?: number
  readonly sensitiveAsks?: 'all' | 'critical' | 'payments'
  /** Grant an app's read and act access on demand, without a card. */
  readonly autoGrant?: boolean
  /** The chat the tools run for (an approval lasts for one chat). */
  readonly session?: string
  /**
   * Hold each card until this settles with the verdict (or rejects when `signal` aborts),
   * instead of answering at once.
   */
  readonly holdAsk?: (
    request: ApprovalRequest,
    signal: AbortSignal,
  ) => Promise<AskResponse | undefined>
}

type Responders = {
  [M in HelperMethod]?: (params: HelperParams<M>) => HelperResult<M> | Promise<HelperResult<M>>
}

const BUTTONS = [
  {
    role: 'AXButton',
    frame: [0, 0, 20, 10] as [number, number, number, number],
    depth: 1,
    n: 1,
    title: 'Compose',
  },
  {
    role: 'AXButton',
    frame: [100, 0, 20, 10] as [number, number, number, number],
    depth: 1,
    n: 2,
    title: 'Send',
  },
  {
    role: 'AXTextField',
    frame: [0, 20, 80, 10] as [number, number, number, number],
    depth: 1,
    n: 3,
    title: 'Subject',
  },
  {
    role: 'AXStaticText',
    frame: [0, 40, 80, 10] as [number, number, number, number],
    depth: 1,
    value: 'Hello',
  },
]

export function snapshotResult(
  nodes: readonly SnapshotNode[] = BUTTONS,
  pid = 7,
): HelperResult<'snapshot'> {
  return {
    pid,
    nodes: [...nodes],
    nodeCount: nodes.length,
    actionable: nodes.filter((n) => 'n' in n).length,
    visited: 9,
    truncated: false,
    elapsedMs: 3,
  }
}

export interface Kit {
  readonly tools: ReadonlyMap<string, ToolDefinition>
  readonly calls: Call[]
  readonly asked: ApprovalRequest[]
  readonly responders: Responders
  readonly store: GrantStore
  readonly sleeps: number[]
  readonly state: { front: { name: string; bundleId: string; pid: number }; title: string | null }
  run(name: string, input: unknown, ctx?: Partial<ToolContext>): Promise<ToolResult>
}

/** Fake helper, fake user and fake clock: nothing real is ever touched. */
export async function createKit(options: KitOptions = {}): Promise<Kit> {
  const calls: Call[] = []
  const asked: ApprovalRequest[] = []
  const sleeps: number[] = []
  const responders: Responders = {}
  const state = {
    front: { name: 'Mail', bundleId: 'com.apple.mail', pid: 7 },
    title: 'Inbox' as string | null,
  }

  const defaults: Required<{ [M in HelperMethod]: (params: HelperParams<M>) => HelperResult<M> }> =
    {
      ping: () => ({ pong: true }),
      frontmost: () => state.front,
      window_title: () => ({ app: state.front.name, title: state.title }),
      snapshot: (p) => snapshotResult(BUTTONS, p.pid ?? 7),
      permissions: () => ({ accessibility: true, screenRecording: true }),
      clipboard_get: () => ({ text: null }),
      clipboard_set: (p) => ({ ok: true, length: p.text.length }),
      act: () => ({ ok: true }),
      open_app: () => ({ ok: true }),
      open_url: () => ({ ok: true }),
      ocr: (p) => ({
        pid: p.pid,
        boxes: [{ text: 'Hello OCR', frame: [10, 10, 40, 20], confidence: 0.9 }],
      }),
      capture: (p) => ({ pid: p.pid, pngBase64: 'AAAA', width: 100, height: 50 }),
    }

  const helper: HelperClient = {
    closed: false,
    close: () => undefined,
    call: async <M extends HelperMethod>(
      method: M,
      params: HelperParams<M>,
      callOptions?: { signal?: AbortSignal; timeoutMs?: number },
    ) => {
      calls.push({ method, params, ...(callOptions === undefined ? {} : { options: callOptions }) })
      const responder = (responders[method] ?? defaults[method]) as (
        p: HelperParams<M>,
      ) => HelperResult<M> | Promise<HelperResult<M>>
      return responder(params)
    },
  }

  const ask: Ask = async (request, signal) => {
    if (request.kind !== 'approval') throw new Error('unexpected question')
    asked.push(request.request)
    if (options.holdAsk !== undefined) {
      const held = await options.holdAsk(request.request, signal)
      if (held !== undefined) return held
    }
    const answer = (options.answer ?? (() => ({ approve: ['act'], scope: 'always' as const })))(
      request.request,
    )
    const ids = request.request.items.map((item) => item.id)
    const approved = ids.filter((id) => answer.approve.includes(id))
    const decision =
      approved.length === 0
        ? 'deny_all'
        : approved.length === ids.length
          ? 'approve_all'
          : 'partial'
    const response: AskResponse = {
      kind: 'verdict',
      verdict: {
        requestId: request.request.id,
        decision,
        itemVerdicts: ids.map((itemId) => ({ itemId, approved: approved.includes(itemId) })),
        ...(answer.scope === undefined ? {} : { scope: answer.scope }),
        source: 'user',
      },
    }
    return Promise.resolve(response)
  }

  const store = await createGrantStore({
    persistence: { read: () => Promise.resolve(undefined), write: () => Promise.resolve() },
    denyList: DEFAULT_DENY_LIST,
  })
  const tools = createComputerTools({
    helper,
    broker: createAppBroker(store, DEFAULT_DENY_LIST),
    ask,
    clock: createFixedClock(1_000_000, options.clockStepMs ?? 10),
    sleep: (ms) => {
      sleeps.push(ms)
      return Promise.resolve()
    },
    hasVision: options.hasVision ?? false,
    ...(options.sensitiveAsks === undefined ? {} : { sensitiveAsks: options.sensitiveAsks }),
    ...(options.autoGrant === true ? { autoGrant: true } : {}),
    ...(options.session === undefined ? {} : { session: options.session }),
  })
  const byName = new Map(tools.map((tool) => [tool.spec.name, tool]))

  return {
    tools: byName,
    calls,
    asked,
    responders,
    store,
    sleeps,
    state,
    async run(name, input, ctx = {}) {
      const tool = byName.get(name)
      if (tool === undefined) throw new Error(`no tool ${name}`)
      const parsed = tool.inputSchema.parse(input)
      return tool.run(parsed, {
        signal: new AbortController().signal,
        turnId: 'turn_1',
        callId: 'call_1',
        cwd: '/work',
        trace: createMemoryTraceSink(),
        ...ctx,
      })
    },
  }
}
