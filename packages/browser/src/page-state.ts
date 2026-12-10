import { z } from 'zod'
import type { CdpClient } from './cdp-client.js'
import { FrameSchema, LifecycleSchema, NavigationRequestedSchema } from './cdp-schemas.js'

/** What the page's own events say: where it is, whether it is still loading, forms it sent. */
export interface PageState {
  url(): string
  loading(): boolean
  networkIdle(): boolean
  /** True, once, when the top frame asked to go to `url` because a form was submitted. */
  takeFormNavigation(url: string): boolean
  stop(): void
}

const FrameIdSchema = z.looseObject({ frameId: z.string() })
const UrlSchema = z.looseObject({ url: z.string() })

const withoutHash = (url: string): string => url.split('#')[0] ?? url

/** Listen to one page's events. `onNewDocument` runs when its top frame loads a new document. */
export function watchPage(
  client: CdpClient,
  sessionId: string,
  topFrameId: string,
  onNewDocument: () => void,
): PageState {
  let url = 'about:blank'
  let loading: ReadonlySet<string> = new Set()
  let idle = false
  let forms: ReadonlySet<string> = new Set()

  const on = (method: string, handle: (params: unknown) => void) =>
    client.on(method, (params, from) => {
      if (from === sessionId) handle(params)
    })

  const stops = [
    on('Page.frameStartedLoading', (params) => {
      const parsed = FrameIdSchema.safeParse(params)
      if (parsed.success) loading = new Set([...loading, parsed.data.frameId])
      idle = false
    }),
    on('Page.frameStoppedLoading', (params) => {
      const parsed = FrameIdSchema.safeParse(params)
      if (parsed.success) loading = new Set([...loading].filter((f) => f !== parsed.data.frameId))
    }),
    on('Page.lifecycleEvent', (params) => {
      const event = LifecycleSchema.safeParse(params)
      if (event.success && event.data.name === 'networkIdle') idle = true
    }),
    on('Page.frameNavigated', (params) => {
      const parsed = FrameSchema.safeParse(params)
      if (!parsed.success || parsed.data.frame.parentId !== undefined) return
      url = parsed.data.frame.url
      forms = new Set()
      onNewDocument()
    }),
    on('Page.navigatedWithinDocument', (params) => {
      const parsed = UrlSchema.safeParse(params)
      if (parsed.success) url = parsed.data.url
    }),
    on('Page.frameRequestedNavigation', (params) => {
      const parsed = NavigationRequestedSchema.safeParse(params)
      if (!parsed.success || parsed.data.frameId !== topFrameId) return
      if (!parsed.data.reason.startsWith('formSubmission')) return
      forms = new Set([...forms, withoutHash(parsed.data.url)])
    }),
    on('Page.javascriptDialogOpening', () => {
      // A dialog would freeze the page: decline it (a "leave this page?" prompt stays unanswered).
      void client
        .send('Page.handleJavaScriptDialog', { accept: false }, { sessionId })
        .catch(() => undefined)
    }),
  ]

  return {
    url: () => url,
    loading: () => loading.size > 0,
    networkIdle: () => idle,
    takeFormNavigation(target) {
      const key = withoutHash(target)
      if (!forms.has(key)) return false
      forms = new Set([...forms].filter((f) => f !== key))
      return true
    },
    stop() {
      for (const each of stops) each()
    },
  }
}
