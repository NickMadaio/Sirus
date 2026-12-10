import {
  createBrowserManager,
  createBrowserTools,
  withBrowserPolicy,
  type BrowserManager,
  type UrlVerdict,
} from '@sirus/browser'
import type { PolicyGate, ToolDefinition } from '@sirus/contracts'
import { checkHost, type EscalateFn, type LookupAll } from '@sirus/web'
import type { UrlProvenance } from './url-provenance.js'

/** What the core takes from the browser package: tools, the render hook and the approval rules. */
export interface BrowserKit {
  readonly manager: BrowserManager
  /** The `browser_*` tools, only while the user turned the browser on and it is installed. */
  tools(): readonly ToolDefinition[]
  /** The rendered read for `read_page`; absent when the browser is off. It throws when not installed. */
  readonly escalate: EscalateFn | undefined
  /** Ask before anything the browser submits. */
  guard(inner: PolicyGate): PolicyGate
  /** The turn is over: its page and browsing context are closed. */
  endTurn(turnId: string): Promise<void>
  /** Stop the browser if this core started it (a shared one belongs to whoever shares it). */
  close(): Promise<void>
}

export interface BrowserKitOptions {
  readonly enabled: boolean
  readonly dataDir: string
  readonly platform: NodeJS.Platform
  readonly provenance: UrlProvenance
  readonly lookup: LookupAll
  readonly fetch: (input: string, init?: RequestInit) => Promise<Response>
  readonly now: () => number
  /** A browser the server owns and shares between cores. Without one, this kit makes its own. */
  readonly shared: BrowserManager | undefined
}

const PRIVATE_NOTE =
  'SIRUS opens a local or private-network address only when you type it yourself.'
const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1)

export function createBrowserKit(options: BrowserKitOptions): BrowserKit {
  const manager =
    options.shared ??
    createBrowserManager({
      dataDir: options.dataDir,
      platform: options.platform,
      arch: process.arch,
      fetch: options.fetch,
      now: options.now,
      consent: () => Promise.resolve(options.enabled),
      vetHost: (host) => checkHost(host, options.lookup),
    })
  const vetUrl = async (url: string, turnId: string): Promise<UrlVerdict> => {
    const host = new URL(url).hostname
    const reason = await checkHost(host, options.lookup)
    if (reason === undefined) return { allowed: true, privateHosts: [] }
    if (options.provenance.typed(turnId, url)) return { allowed: true, privateHosts: [host] }
    return { allowed: false, reason: `${capital(reason)}. ${PRIVATE_NOTE}` }
  }
  const tools = createBrowserTools({ browser: manager, vetUrl })
  return {
    manager,
    tools: () => (options.enabled && manager.status() === 'ready' ? tools : []),
    escalate: options.enabled ? (url, signal) => manager.render(url, signal) : undefined,
    guard: (inner) => withBrowserPolicy(inner, manager),
    endTurn: (turnId) => manager.endTurn(turnId),
    close: () => (options.shared === undefined ? manager.close() : Promise.resolve()),
  }
}
