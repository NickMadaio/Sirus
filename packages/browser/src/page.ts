import { z } from 'zod'
import type { CdpClient } from './cdp-client.js'
import {
  AxTreeSchema,
  EvalResultSchema,
  FrameSchema,
  HistorySchema,
  LifecycleSchema,
  NavigateResultSchema,
  RequestPausedSchema,
  ResolvedNodeSchema,
} from './cdp-schemas.js'
import {
  CLEAR_FUNCTION,
  CLICK_FUNCTION,
  DESCRIBE_FUNCTION,
  ElementInfoSchema,
  FOCUS_FUNCTION,
  MEASURE_FUNCTION,
  MeasureSchema,
  SELECT_FUNCTION,
  SelectResultSchema,
  isSecretField,
  type ElementInfo,
} from './element-info.js'
import type { RequestGuard } from './request-guard.js'
import { EMPTY_REFS, buildSnapshot, renderSnapshot, type RefTable } from './snapshot.js'

export interface PageTiming {
  /** Wait after an action before looking for a navigation it started. */
  readonly settleDelayMs: number
  readonly pollMs: number
  /** How long a loaded page must stay quiet. */
  readonly quietMs: number
  readonly navigationTimeoutMs: number
  readonly actionTimeoutMs: number
}

export const DEFAULT_TIMING: PageTiming = {
  settleDelayMs: 300,
  pollMs: 100,
  quietMs: 1_000,
  navigationTimeoutMs: 20_000,
  actionTimeoutMs: 8_000,
}

export interface PageDeps {
  readonly client: CdpClient
  readonly sessionId: string
  readonly targetId: string
  readonly guard: RequestGuard
  readonly userAgent?: string | undefined
  readonly sleep: (ms: number) => Promise<void>
  readonly now: () => number
  readonly timing?: PageTiming | undefined
}

export type PageResult =
  { readonly ok: true; readonly message: string } | { readonly ok: false; readonly message: string }

export interface BrowserPage {
  readonly targetId: string
  url(): string
  /** Open an address. `hosts` are private hosts the user named, which this page may reach. */
  goto(url: string, hosts: readonly string[], signal?: AbortSignal): Promise<PageResult>
  snapshot(): Promise<string>
  describe(ref: string): Promise<ElementInfo | undefined>
  /** `approved` is true when the user said yes to a submission this call may make. */
  click(ref: string, approved: boolean): Promise<PageResult>
  type(ref: string, text: string, submit: boolean, approved: boolean): Promise<PageResult>
  select(ref: string, value: string, approved: boolean): Promise<PageResult>
  back(): Promise<PageResult>
  html(): Promise<string>
  text(): Promise<string>
  close(): Promise<void>
}

const MAX_HTML_CHARS = 5_000_000
const STALE = 'That reference is not on the page any more. Take a new browser_snapshot first.'
const fail = (message: string): PageResult => ({ ok: false, message })

/** Turn a browser target into a page the tools can use. */
export async function createPage(deps: PageDeps): Promise<BrowserPage> {
  const { client, sessionId, guard } = deps
  const timing = deps.timing ?? DEFAULT_TIMING
  const sess = { sessionId }
  let refs: RefTable = EMPTY_REFS
  let previousLines: readonly string[] | undefined
  let url = 'about:blank'
  let loading: ReadonlySet<string> = new Set()
  let networkIdle = false

  const call = (method: string, params: Record<string, unknown> = {}): Promise<unknown> =>
    client.send(method, params, sess)
  const callParsed = <S extends z.ZodType>(
    schema: S,
    method: string,
    params: Record<string, unknown> = {},
  ): Promise<z.output<S>> => client.sendParsed(schema, method, params, sess)

  const forThisPage =
    (handle: (params: unknown) => void) =>
    (params: unknown, from: string | undefined): void => {
      if (from === sessionId) handle(params)
    }

  const stops = [
    client.on(
      'Fetch.requestPaused',
      forThisPage((params) => {
        const parsed = RequestPausedSchema.safeParse(params)
        if (parsed.success) void answerRequest(parsed.data)
      }),
    ),
    client.on(
      'Page.frameStartedLoading',
      forThisPage((params) => {
        const frameId = z.looseObject({ frameId: z.string() }).safeParse(params)
        if (frameId.success) loading = new Set([...loading, frameId.data.frameId])
        networkIdle = false
      }),
    ),
    client.on(
      'Page.frameStoppedLoading',
      forThisPage((params) => {
        const frameId = z.looseObject({ frameId: z.string() }).safeParse(params)
        if (frameId.success)
          loading = new Set([...loading].filter((f) => f !== frameId.data.frameId))
      }),
    ),
    client.on(
      'Page.lifecycleEvent',
      forThisPage((params) => {
        const event = LifecycleSchema.safeParse(params)
        if (event.success && event.data.name === 'networkIdle') networkIdle = true
      }),
    ),
    client.on(
      'Page.frameNavigated',
      forThisPage((params) => {
        const parsed = FrameSchema.safeParse(params)
        if (!parsed.success || parsed.data.frame.parentId !== undefined) return
        url = parsed.data.frame.url
        refs = EMPTY_REFS
        previousLines = undefined
      }),
    ),
    client.on(
      'Page.navigatedWithinDocument',
      forThisPage((params) => {
        const parsed = z.looseObject({ url: z.string() }).safeParse(params)
        if (parsed.success) url = parsed.data.url
      }),
    ),
    client.on(
      'Page.javascriptDialogOpening',
      forThisPage(() => {
        // A dialog would freeze the page: decline it (a "leave this page?" prompt stays unanswered).
        void call('Page.handleJavaScriptDialog', { accept: false }).catch(() => undefined)
      }),
    ),
  ]

  async function answerRequest(request: z.output<typeof RequestPausedSchema>): Promise<void> {
    const verdict = await guard.decide({
      url: request.request.url,
      method: request.request.method,
      resourceType: request.resourceType,
    })
    const answer =
      verdict.action === 'continue'
        ? call('Fetch.continueRequest', { requestId: request.requestId })
        : call('Fetch.failRequest', {
            requestId: request.requestId,
            errorReason: 'BlockedByClient',
          })
    await answer.catch(() => undefined)
  }

  async function settle(timeoutMs: number): Promise<void> {
    const deadline = deps.now() + timeoutMs
    let quietSince: number | undefined
    while (deps.now() < deadline) {
      if (loading.size === 0) {
        quietSince ??= deps.now()
        if (networkIdle || deps.now() - quietSince >= timing.quietMs) return
      } else {
        quietSince = undefined
      }
      await deps.sleep(timing.pollMs)
    }
  }

  const evaluate = async (expression: string): Promise<unknown> => {
    const out = await callParsed(EvalResultSchema, 'Runtime.evaluate', {
      expression,
      returnByValue: true,
    })
    return out.result.value
  }

  async function onElement(ref: string, declaration: string, args: readonly unknown[] = []) {
    const backendNodeId = refs.byRef.get(ref)
    if (backendNodeId === undefined) return undefined
    const resolved = await callParsed(ResolvedNodeSchema, 'DOM.resolveNode', {
      backendNodeId,
    }).catch(() => undefined)
    const objectId = resolved?.object.objectId
    if (objectId === undefined) return undefined
    try {
      const out = await callParsed(EvalResultSchema, 'Runtime.callFunctionOn', {
        objectId,
        functionDeclaration: declaration,
        arguments: args.map((value) => ({ value })),
        returnByValue: true,
      })
      return out.exceptionDetails === undefined ? { value: out.result.value } : undefined
    } finally {
      await call('Runtime.releaseObject', { objectId }).catch(() => undefined)
    }
  }

  const notes = (): string =>
    guard
      .takeBlocks()
      .map((block) => ` ${block}`)
      .join('')

  async function afterAction(summary: string): Promise<PageResult> {
    await deps.sleep(timing.settleDelayMs)
    await settle(timing.actionTimeoutMs)
    return { ok: true, message: `${summary} Now at ${url}.${notes()}` }
  }

  async function describe(ref: string): Promise<ElementInfo | undefined> {
    const found = await onElement(ref, DESCRIBE_FUNCTION).catch(() => undefined)
    const parsed = ElementInfoSchema.safeParse(found?.value)
    return parsed.success ? parsed.data : undefined
  }

  async function press(ref: string): Promise<boolean> {
    const found = await onElement(ref, MEASURE_FUNCTION)
    const spot = MeasureSchema.safeParse(found?.value)
    if (!spot.success) return false
    if (spot.data.w <= 0 || spot.data.h <= 0)
      return (await onElement(ref, CLICK_FUNCTION)) !== undefined
    const at = { x: spot.data.x, y: spot.data.y, button: 'left', clickCount: 1 }
    await call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: at.x, y: at.y })
    await call('Input.dispatchMouseEvent', { type: 'mousePressed', ...at })
    await call('Input.dispatchMouseEvent', { type: 'mouseReleased', ...at })
    return true
  }

  const enter = async (type: 'keyDown' | 'keyUp'): Promise<unknown> =>
    call('Input.dispatchKeyEvent', {
      type,
      key: 'Enter',
      code: 'Enter',
      windowsVirtualKeyCode: 13,
      ...(type === 'keyDown' ? { text: '\r' } : {}),
    })

  const withApproval = async (
    approved: boolean,
    work: () => Promise<PageResult>,
  ): Promise<PageResult> => {
    guard.allowPost(approved)
    try {
      return await work()
    } finally {
      guard.allowPost(false)
    }
  }

  await call('Page.enable')
  await call('DOM.enable')
  await call('Accessibility.enable')
  await call('Page.setLifecycleEventsEnabled', { enabled: true })
  await call('Emulation.setDeviceMetricsOverride', {
    width: 1280,
    height: 800,
    deviceScaleFactor: 1,
    mobile: false,
  })
  if (deps.userAgent !== undefined) {
    await call('Emulation.setUserAgentOverride', { userAgent: deps.userAgent })
  }
  await call('Fetch.enable', { patterns: [{ urlPattern: '*' }] })

  return {
    targetId: deps.targetId,
    url: () => url,
    async goto(address, hosts, signal) {
      guard.allowHosts(hosts)
      guard.takeBlocks()
      const result = await callParsed(NavigateResultSchema, 'Page.navigate', { url: address })
      if (result.errorText !== undefined) {
        const blocked = notes().trim()
        return fail(blocked === '' ? `Could not open ${address} (${result.errorText}).` : blocked)
      }
      await settle(signal?.aborted === true ? 0 : timing.navigationTimeoutMs)
      const title = await evaluate('document.title')
      return {
        ok: true,
        message: `Opened ${url}${typeof title === 'string' && title !== '' ? ` ("${title}")` : ''}.${notes()}`,
      }
    },
    async snapshot() {
      const tree = await callParsed(AxTreeSchema, 'Accessibility.getFullAXTree')
      const built = buildSnapshot(tree.nodes, refs)
      const title = await evaluate('document.title')
      const text = renderSnapshot({
        url,
        title: typeof title === 'string' ? title : '',
        lines: built.lines,
        previous: previousLines,
      })
      refs = built.refs
      previousLines = built.lines
      return `${text}${notes()}`
    },
    describe,
    async click(ref, approved) {
      return withApproval(approved, async () => {
        if (!(await press(ref).catch(() => false))) return fail(STALE)
        return afterAction(`Clicked ${ref}.`)
      })
    },
    async type(ref, text, submit, approved) {
      const info = await describe(ref)
      if (info === undefined) return fail(STALE)
      if (isSecretField(info)) {
        return fail(
          'SIRUS never types into password, code or file fields. Ask the user to fill it in.',
        )
      }
      return withApproval(approved, async () => {
        const focused = await onElement(ref, text === '' ? CLEAR_FUNCTION : FOCUS_FUNCTION).catch(
          () => undefined,
        )
        if (focused === undefined) return fail(STALE)
        if (text !== '') await call('Input.insertText', { text })
        if (!submit) return { ok: true, message: `Typed into ${ref}.${notes()}` }
        await enter('keyDown')
        await enter('keyUp')
        return afterAction(`Typed into ${ref} and pressed Enter.`)
      })
    },
    async select(ref, value, approved) {
      return withApproval(approved, async () => {
        const found = await onElement(ref, SELECT_FUNCTION, [value]).catch(() => undefined)
        if (found === undefined) return fail(STALE)
        const result = SelectResultSchema.safeParse(found.value)
        if (!result.success) return fail('The page did not answer.')
        if (!result.data.ok) {
          const options = result.data.options?.join(', ')
          return fail(
            `${result.data.reason}${options === undefined ? '' : ` Options: ${options}.`}`,
          )
        }
        return afterAction(`Chose "${result.data.label}" in ${ref}.`)
      })
    },
    async back() {
      const history = await callParsed(HistorySchema, 'Page.getNavigationHistory')
      const previous = history.entries[history.currentIndex - 1]
      if (previous === undefined) return fail('There is no earlier page.')
      await call('Page.navigateToHistoryEntry', { entryId: previous.id })
      return afterAction('Went back.')
    },
    async html() {
      const html = await evaluate('document.documentElement.outerHTML')
      return typeof html === 'string' ? html.slice(0, MAX_HTML_CHARS) : ''
    },
    async text() {
      const text = await evaluate('document.body ? document.body.innerText : ""')
      return typeof text === 'string' ? text : ''
    },
    async close() {
      for (const stop of stops) stop()
      await client.send('Target.closeTarget', { targetId: deps.targetId }).catch(() => undefined)
    },
  }
}
