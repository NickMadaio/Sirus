import { z } from 'zod'
import type { CdpClient } from './cdp-client.js'
import { AttachedEventSchema } from './cdp-schemas.js'
import type { RequestGuard } from './request-guard.js'
import { guardTarget, type ProxyAuth } from './target-guard.js'

/** Every new target is attached and held paused until SIRUS has guarded it. */
export const AUTO_ATTACH = {
  autoAttach: true,
  waitForDebuggerOnStart: true,
  flatten: true,
} as const

/** One of SIRUS's browsing contexts, as far as new targets in it are concerned. */
export interface ContextEntry {
  readonly guard: RequestGuard
  readonly proxy: ProxyAuth
  /** Claim a new page as this context's own. False when it already has its page. */
  claim(sessionId: string, targetId: string): boolean
}

export interface TargetWatch {
  register(browserContextId: string, entry: ContextEntry): void
  unregister(browserContextId: string): void
  /** Turn on auto-attach for the whole browser. */
  start(): Promise<void>
  stop(): void
}

const DetachedSchema = z.looseObject({ sessionId: z.string() })
type Attached = z.infer<typeof AttachedEventSchema>

/**
 * Watch every target the browser makes (pages, iframes, workers, service workers), whatever made
 * it: each is paused when it appears. A page is kept only when it is the first page of one of
 * SIRUS's contexts (the page SIRUS asked for); every other page, a pop-up with or without an
 * opener, is closed before it runs. Any other target gets the request guard of its context
 * before it is resumed; one that cannot be guarded, or that belongs to no context of SIRUS's,
 * is never resumed.
 */
export function watchTargets(client: CdpClient): TargetWatch {
  let contexts: ReadonlyMap<string, ContextEntry> = new Map()
  let guarded: ReadonlyMap<string, () => void> = new Map()
  let started = false
  let stopped = false

  const close = (targetId: string): void => {
    void client.send('Target.closeTarget', { targetId }).catch(() => undefined)
  }

  async function prepare(attached: Attached, entry: ContextEntry): Promise<void> {
    const { sessionId, targetInfo } = attached
    const sess = { sessionId }
    try {
      const stop = await guardTarget({ client, sessionId, guard: entry.guard, proxy: entry.proxy })
      guarded = new Map(guarded).set(sessionId, stop)
      if (targetInfo.type === 'iframe') {
        await client
          .send('Network.setBypassServiceWorker', { bypass: true }, sess)
          .catch(() => undefined)
      }
      await client.send('Target.setAutoAttach', AUTO_ATTACH, sess).catch(() => undefined)
      await client.send('Runtime.runIfWaitingForDebugger', {}, sess)
    } catch {
      // Left paused: a target SIRUS cannot watch never runs. It goes when its context does.
    }
  }

  function onAttached(params: unknown, from: string | undefined): void {
    if (stopped) return
    const parsed = AttachedEventSchema.safeParse(params)
    if (!parsed.success) return
    const { sessionId, targetInfo } = parsed.data
    const entry =
      targetInfo.browserContextId === undefined
        ? undefined
        : contexts.get(targetInfo.browserContextId)
    if (targetInfo.type === 'page') {
      if (entry?.claim(sessionId, targetInfo.targetId) === true) return
      // The blank page the browser starts with is attached while auto-attach is turned on.
      if (!started && from === undefined) return
      close(targetInfo.targetId)
      return
    }
    if (entry === undefined) {
      close(targetInfo.targetId)
      return
    }
    void prepare(parsed.data, entry)
  }

  const stops = [
    client.on('Target.attachedToTarget', onAttached),
    client.on('Target.detachedFromTarget', (params) => {
      const parsed = DetachedSchema.safeParse(params)
      if (!parsed.success) return
      guarded.get(parsed.data.sessionId)?.()
      guarded = new Map([...guarded].filter(([id]) => id !== parsed.data.sessionId))
    }),
  ]

  return {
    register(id, entry) {
      contexts = new Map(contexts).set(id, entry)
    },
    unregister(id) {
      contexts = new Map([...contexts].filter(([key]) => key !== id))
    },
    async start() {
      await client.send('Target.setAutoAttach', AUTO_ATTACH)
      started = true
    },
    stop() {
      stopped = true
      for (const each of stops) each()
      for (const each of guarded.values()) each()
      guarded = new Map()
    },
  }
}
