import type { PolicyDecision, PolicyGate } from '@sirus/contracts'
import { submitReason, type ElementInfo } from './element-info.js'

export interface BrowserPolicyView {
  /** What the open page says about an element; undefined when there is none. */
  describe(ref: string): Promise<ElementInfo | undefined>
  currentUrl(): string | undefined
}

const TYPED_PREVIEW_CHARS = 80

function siteOf(view: BrowserPolicyView): string {
  const url = view.currentUrl()
  if (url === undefined) return 'the page'
  try {
    return new URL(url).host || 'the page'
  } catch {
    return 'the page'
  }
}

const asking = (
  base: PolicyDecision,
  reason: string,
  lines: readonly string[],
): PolicyDecision => ({
  action: 'ask',
  reason,
  lines: [...new Set([...(base.lines ?? []), ...lines])],
})

async function clickDecision(
  base: PolicyDecision,
  view: BrowserPolicyView,
  ref: unknown,
): Promise<PolicyDecision> {
  const info = typeof ref === 'string' ? await view.describe(ref) : undefined
  const why = info === undefined ? undefined : submitReason(info)
  if (why === undefined) return base
  return asking(base, `The click is ${why}`, [
    `Clicks ${why} on ${siteOf(view)}`,
    'This can send information to the site',
  ])
}

/**
 * Submitting asks the user, every time: typing with Enter, clicking a submit button, a link that
 * sends data. Plain navigation and reading never ask. (A form sent any other way is refused by the
 * browser itself; see the request guard.)
 */
export function withBrowserPolicy(inner: PolicyGate, view: BrowserPolicyView): PolicyGate {
  return {
    async decide(call, tool, input) {
      const base = await inner.decide(call, tool, input)
      if (base.action === 'block') return base
      if (call.name === 'browser_type' && call.arguments.submit === true) {
        const text = call.arguments.text
        const typed = (typeof text === 'string' ? text : '').slice(0, TYPED_PREVIEW_CHARS)
        return asking(base, 'The text is submitted to a site', [
          `Types "${typed}" and presses Enter on ${siteOf(view)}`,
          'This sends what is in the form to the site',
        ])
      }
      if (call.name === 'browser_click') return clickDecision(base, view, call.arguments.ref)
      return base
    },
  }
}
