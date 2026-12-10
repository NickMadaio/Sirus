import type { z } from 'zod'
import type { CdpClient } from './cdp-client.js'
import {
  AxTreeSchema,
  EvalResultSchema,
  HistorySchema,
  NavigateResultSchema,
} from './cdp-schemas.js'
import {
  CLEAR_FUNCTION,
  FOCUS_FUNCTION,
  SELECT_FUNCTION,
  SelectResultSchema,
  classifyClick,
  isSecretField,
  searchScope,
  type ElementInfo,
  type SendScope,
} from './element-info.js'
import { createPageDom } from './page-dom.js'
import { clickSendRefused, isLoud, sendNotes, typeSendRefused } from './page-notes.js'
import { watchPage } from './page-state.js'
import type { BlockedSend, RequestGuard } from './request-guard.js'
import { EMPTY_REFS, buildSnapshot, renderSnapshot, type RefTable } from './snapshot.js'
import { guardTarget, type ProxyAuth } from './target-guard.js'
import { AUTO_ATTACH } from './target-watch.js'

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

/** The page's proxy: its credentials, the private hosts it may reach, and what it refused. */
export interface PageNetwork extends ProxyAuth {
  allowHosts(hosts: readonly string[]): void
  takeRefusals(): readonly string[]
}

export interface PageDeps {
  readonly client: CdpClient
  readonly sessionId: string
  readonly targetId: string
  readonly guard: RequestGuard
  readonly network: PageNetwork
  readonly userAgent?: string | undefined
  readonly sleep: (ms: number) => Promise<void>
  readonly now: () => number
  readonly timing?: PageTiming | undefined
  /** True when `text` is a secret SIRUS keeps (a key in the keychain): it is never typed. */
  readonly isSecretText?: ((text: string) => Promise<boolean>) | undefined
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
  /** `scope` is the one sending request the user approved for this call, if any. */
  click(ref: string, scope?: SendScope): Promise<PageResult>
  type(ref: string, text: string, submit: boolean, scope?: SendScope): Promise<PageResult>
  select(ref: string, value: string, scope?: SendScope): Promise<PageResult>
  back(): Promise<PageResult>
  html(): Promise<string>
  text(): Promise<string>
  /** The last request that would have sent data and was refused, for a retry's approval card. */
  lastBlockedSend(): BlockedSend | undefined
  close(): Promise<void>
}

const MAX_HTML_CHARS = 5_000_000
const MAX_TEXT_CHARS = 1_000_000
const MAX_AX_DEPTH = 60
const MAX_AX_NODES = 20_000
const STALE = 'That reference is not on the page any more. Take a new browser_snapshot first.'
const SECRET =
  'SIRUS never types into password, code, card or file fields. Ask the user to fill it in.'
const SECRET_TEXT =
  'That text is a key SIRUS keeps in the keychain, so it is never typed into a page.'
const MOVED = 'The page moved the cursor away from that field, so nothing was typed.'
const fail = (message: string): PageResult => ({ ok: false, message })

// The page is sliced inside the browser, so a huge document is never sent whole.
const HTML_EXPRESSION = `(() => { const el = document.documentElement; return el ? el.outerHTML.slice(0, ${String(MAX_HTML_CHARS)}) : '' })()`
const TEXT_EXPRESSION = `(() => document.body ? document.body.innerText.slice(0, ${String(MAX_TEXT_CHARS)}) : '')()`

/** Turn a browser target into a page the tools can use. */
export async function createPage(deps: PageDeps): Promise<BrowserPage> {
  const { client, sessionId, guard, network, targetId } = deps
  const timing = deps.timing ?? DEFAULT_TIMING
  const sess = { sessionId }
  let refs: RefTable = EMPTY_REFS
  let previousLines: readonly string[] | undefined

  const call = (method: string, params: Record<string, unknown> = {}): Promise<unknown> =>
    client.send(method, params, sess)
  const callParsed = <S extends z.ZodType>(
    schema: S,
    method: string,
    params: Record<string, unknown> = {},
  ): Promise<z.output<S>> => client.sendParsed(schema, method, params, sess)

  const state = watchPage(client, sessionId, targetId, () => {
    refs = EMPTY_REFS
    previousLines = undefined
  })
  const dom = createPageDom(call, callParsed, (ref) => refs.byRef.get(ref))

  async function settle(timeoutMs: number): Promise<void> {
    const deadline = deps.now() + timeoutMs
    let quietSince: number | undefined
    while (deps.now() < deadline) {
      if (!state.loading()) {
        quietSince ??= deps.now()
        if (state.networkIdle() || deps.now() - quietSince >= timing.quietMs) return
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

  const notes = (sends: readonly BlockedSend[] = guard.takeBlockedSends()): string =>
    [...guard.takeBlocks(), ...network.takeRefusals(), ...sendNotes(sends)]
      .map((line) => ` ${line}`)
      .join('')

  async function afterAction(summary: string): Promise<PageResult> {
    await deps.sleep(timing.settleDelayMs)
    await settle(timing.actionTimeoutMs)
    return { ok: true, message: `${summary} Now at ${state.url()}.${notes()}` }
  }

  /** Run an action with the user's approval (if any) in force, then end it. */
  const withScope = async (
    scope: SendScope | undefined,
    work: () => Promise<PageResult>,
  ): Promise<PageResult> => {
    guard.approve(scope)
    try {
      return await work()
    } finally {
      guard.approve(undefined)
    }
  }

  /** After an action: a send the page tried is the model's business, so it is told to ask. */
  const refusedSends = (
    result: PageResult,
    refused: (sends: readonly BlockedSend[]) => string,
  ): PageResult => {
    const sends = guard.takeBlockedSends()
    const loud = sends.filter(isLoud)
    if (loud.length === 0) {
      const extra = notes(sends)
      return extra === '' ? result : { ...result, message: `${result.message}${extra}` }
    }
    return fail(`${refused(loud)}${notes([])}`)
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
  const stopGuard = await guardTarget({
    client,
    sessionId,
    guard,
    proxy: network,
    classify: (request) => {
      const top = request.frameId === targetId
      return {
        topFrame: top,
        formSubmission:
          top &&
          request.resourceType === 'Document' &&
          state.takeFormNavigation(request.request.url),
        fromUrl: state.url(),
      }
    },
  })
  // Service workers would answer requests themselves; the page always goes to the network.
  await call('Network.setBypassServiceWorker', { bypass: true }).catch(() => undefined)
  await call('Target.setAutoAttach', AUTO_ATTACH).catch(() => undefined)
  await call('Runtime.runIfWaitingForDebugger').catch(() => undefined)

  async function typeInto(ref: string, text: string, submit: boolean): Promise<PageResult> {
    const focused = await dom
      .onElement(ref, text === '' ? CLEAR_FUNCTION : FOCUS_FUNCTION)
      .catch(() => undefined)
    if (focused === undefined) return fail(STALE)
    if (text !== '') {
      // Checked again right before the text goes in: the page may have moved the focus.
      const check = await dom.focusIsOn(ref)
      if (!check.ok) return fail(check.secret ? SECRET : MOVED)
      await call('Input.insertText', { text })
    }
    if (!submit) return { ok: true, message: `Typed into ${ref}.` }
    for (const type of ['keyDown', 'keyUp'] as const) {
      await call('Input.dispatchKeyEvent', {
        type,
        key: 'Enter',
        code: 'Enter',
        windowsVirtualKeyCode: 13,
        ...(type === 'keyDown' ? { text: '\r' } : {}),
      })
    }
    return afterAction(`Typed into ${ref} and pressed Enter.`)
  }

  return {
    targetId,
    url: () => state.url(),
    async goto(address, hosts, signal) {
      guard.allowHosts(hosts)
      network.allowHosts(hosts)
      guard.forgetBlockedSend()
      notes()
      const result = await callParsed(NavigateResultSchema, 'Page.navigate', { url: address })
      if (result.errorText !== undefined) {
        const blocked = notes().trim()
        return fail(blocked === '' ? `Could not open ${address} (${result.errorText}).` : blocked)
      }
      await settle(signal?.aborted === true ? 0 : timing.navigationTimeoutMs)
      const title = await evaluate('document.title')
      return {
        ok: true,
        message: `Opened ${state.url()}${typeof title === 'string' && title !== '' ? ` ("${title}")` : ''}.${notes()}`,
      }
    },
    async snapshot() {
      const tree = await callParsed(AxTreeSchema, 'Accessibility.getFullAXTree', {
        depth: MAX_AX_DEPTH,
      })
      const built = buildSnapshot(tree.nodes.slice(0, MAX_AX_NODES), refs)
      const title = await evaluate('document.title')
      const text = renderSnapshot({
        url: state.url(),
        title: typeof title === 'string' ? title : '',
        lines: built.lines,
        previous: previousLines,
      })
      refs = built.refs
      previousLines = built.lines
      return `${text}${notes()}`
    },
    describe: (ref) => dom.describe(ref),
    async click(ref, scope) {
      const info = await dom.describe(ref)
      const kind = info === undefined ? undefined : classifyClick(info, state.url())
      const search = kind?.kind === 'search' ? kind.scope : undefined
      return withScope(scope ?? search, async () => {
        if (!(await dom.press(ref).catch(() => false))) return fail(STALE)
        await deps.sleep(timing.settleDelayMs)
        await settle(timing.actionTimeoutMs)
        const done: PageResult = { ok: true, message: `Clicked ${ref}. Now at ${state.url()}.` }
        return refusedSends(done, (sends) => clickSendRefused(ref, sends))
      })
    },
    async type(ref, text, submit, scope) {
      const info = await dom.describe(ref)
      if (info === undefined) return fail(STALE)
      if (isSecretField(info)) return fail(SECRET)
      if (text !== '' && (await deps.isSecretText?.(text)) === true) return fail(SECRET_TEXT)
      const search = submit ? searchScope(info) : undefined
      return withScope(scope ?? search, async () => {
        const result = await typeInto(ref, text, submit)
        if (!result.ok) return result
        return refusedSends(result, (sends) => typeSendRefused(ref, sends))
      })
    },
    async select(ref, value, scope) {
      return withScope(scope, async () => {
        const found = await dom.onElement(ref, SELECT_FUNCTION, [value]).catch(() => undefined)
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
      const html = await evaluate(HTML_EXPRESSION)
      return typeof html === 'string' ? html.slice(0, MAX_HTML_CHARS) : ''
    },
    async text() {
      const text = await evaluate(TEXT_EXPRESSION)
      return typeof text === 'string' ? text.slice(0, MAX_TEXT_CHARS) : ''
    },
    lastBlockedSend: () => guard.lastBlockedSend(),
    async close() {
      stopGuard()
      state.stop()
      await client.send('Target.closeTarget', { targetId }).catch(() => undefined)
    },
  }
}
