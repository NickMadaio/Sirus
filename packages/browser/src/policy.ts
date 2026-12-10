import type { PolicyDecision, PolicyGate, ToolCall } from '@sirus/contracts'
import {
  classifyClick,
  formScope,
  isSecretField,
  type ElementInfo,
  type SendScope,
} from './element-info.js'
import type { BlockedSend } from './request-guard.js'

/** What the approval rules need from the browser, for one turn's page. */
export interface BrowserPolicyView {
  /** What the turn's page says about an element; undefined when there is none. */
  describe(turnId: string, ref: string): Promise<ElementInfo | undefined>
  currentUrl(turnId: string): string | undefined
  /** The last send the page refused (for a click retried with postAllowed). */
  lastBlockedSend(turnId: string): BlockedSend | undefined
  /** Record the one send an approval card offered for a call; the tool takes it if approved. */
  offer(turnId: string, callId: string, scope: SendScope | undefined): void
}

const TYPED_PREVIEW_CHARS = 80

function siteOf(view: BrowserPolicyView, turnId: string): string {
  const url = view.currentUrl(turnId)
  if (url === undefined) return 'the page'
  try {
    return new URL(url).host || 'the page'
  } catch {
    return 'the page'
  }
}

const quoted = (label: string): string => (label === '' ? '' : ` "${label}"`)
const where = (scope: SendScope): string => `${scope.host} (${scope.method})`

interface Ask {
  readonly reason: string
  readonly lines: readonly string[]
  readonly scope: SendScope | undefined
}

/** Ask, keeping what an inner rule said, and record exactly what the card offers. */
function asking(
  base: PolicyDecision,
  call: ToolCall,
  turnId: string,
  view: BrowserPolicyView,
  ask: Ask,
): PolicyDecision {
  view.offer(turnId, call.id, ask.scope)
  return {
    action: 'ask',
    reason: ask.reason,
    lines: [...new Set([...(base.lines ?? []), ...ask.lines])],
  }
}

function retryAsk(view: BrowserPolicyView, turnId: string, ref: string): Ask {
  const site = siteOf(view, turnId)
  const blocked = view.lastBlockedSend(turnId)
  if (blocked === undefined) {
    return {
      reason: 'The click may send information to a site',
      lines: [
        `Clicks ${ref} on ${site}`,
        'The page asked to send something, but SIRUS cannot say what',
      ],
      scope: undefined,
    }
  }
  const scope = { method: blocked.method, host: blocked.host }
  return {
    reason: 'The click sends information to a site',
    lines: [
      `Clicks ${ref} on ${site} and lets the page send data to ${where(scope)}`,
      'The page tried to send this when the click was tried before',
    ],
    scope,
  }
}

async function clickAsk(
  view: BrowserPolicyView,
  turnId: string,
  args: ToolCall['arguments'],
): Promise<Ask | undefined> {
  const ref = typeof args.ref === 'string' ? args.ref : undefined
  if (ref === undefined) return undefined
  if (args.postAllowed === true) return retryAsk(view, turnId, ref)
  const info = await view.describe(turnId, ref)
  if (info === undefined) return undefined
  const site = siteOf(view, turnId)
  const kind = classifyClick(info, view.currentUrl(turnId))
  if (kind.kind === 'plain-link' || kind.kind === 'search') return undefined
  if (kind.kind === 'submit') {
    return {
      reason: 'The click submits a form',
      lines: [
        `Sends the form on ${site} to ${where(kind.scope)}`,
        `Clicks${quoted(kind.label)} (${ref})`,
      ],
      scope: kind.scope,
    }
  }
  return {
    reason: `The click is on ${kind.what}`,
    lines: [
      `Clicks ${kind.what}${quoted(kind.label)} on ${site}`,
      'Anything the page then tries to send is still blocked until you approve it',
    ],
    scope: undefined,
  }
}

async function typeAsk(
  view: BrowserPolicyView,
  turnId: string,
  args: ToolCall['arguments'],
): Promise<Ask | undefined> {
  const ref = typeof args.ref === 'string' ? args.ref : ''
  const submit = args.submit === true
  const info = await view.describe(turnId, ref)
  // A secret field is refused by the page itself; there is nothing to approve.
  if (info !== undefined && isSecretField(info)) return undefined
  if (!submit && info?.searchField === true) return undefined
  const text = typeof args.text === 'string' ? args.text : ''
  const field = info === undefined || info.label === '' ? 'a field' : `"${info.label}"`
  const typed = `Types "${text.slice(0, TYPED_PREVIEW_CHARS)}" into ${field} on ${siteOf(view, turnId)}`
  if (!submit) {
    return { reason: 'The text is typed into a site', lines: [typed], scope: undefined }
  }
  const scope = info === undefined ? undefined : formScope(info.form)
  return {
    reason: 'The text is submitted to a site',
    lines: [
      typed,
      scope === undefined
        ? 'Presses Enter, which may send what is in it to the site'
        : `Presses Enter, which sends the form to ${where(scope)}`,
    ],
    scope,
  }
}

/**
 * Submitting asks the user, every time: typing (except into a search box), pressing Enter, any
 * button, a link off the site or one that sends data. The card names the field, the site and,
 * for a form, the host and method it sends to; the approval covers exactly that one send. Plain
 * links within the site, a search button, navigation and reading never ask. Anything a page sends
 * on its own is refused by the browser itself (see the request guard).
 */
export function withBrowserPolicy(inner: PolicyGate, view: BrowserPolicyView): PolicyGate {
  return {
    async decide(call, tool, input) {
      const base = await inner.decide(call, tool, input)
      if (base.action === 'block') return base
      const { turnId } = input
      const ask =
        call.name === 'browser_click'
          ? await clickAsk(view, turnId, call.arguments)
          : call.name === 'browser_type'
            ? await typeAsk(view, turnId, call.arguments)
            : undefined
      return ask === undefined ? base : asking(base, call, turnId, view, ask)
    },
  }
}
