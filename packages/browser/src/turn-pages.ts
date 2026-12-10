import type { SendScope } from './element-info.js'
import type { BrowserPage } from './page.js'

export interface TurnPagesOptions {
  /** A turn's page left untouched this long is closed. */
  readonly idleMs: number
}

/**
 * One page (in its own browsing context) per turn, and the approvals made in that turn. A turn's
 * page is closed when the turn ends or sits idle, so nothing it holds (cookies, a half-filled
 * form, an approval) is there for another turn.
 */
export interface TurnPages {
  get(turnId: string, open: () => Promise<BrowserPage>): Promise<BrowserPage>
  /** The turn's page if it is open, without opening one. */
  current(turnId: string): BrowserPage | undefined
  end(turnId: string): Promise<void>
  endAll(): Promise<void>
  /** The browser went away: drop every page without closing it. */
  forget(): void
  /** What the approval card for `callId` showed the user: the one send the call may make. */
  offer(turnId: string, callId: string, scope: SendScope | undefined): void
  takeOffer(turnId: string, callId: string): SendScope | undefined
}

interface Entry {
  readonly page: Promise<BrowserPage>
  readonly open?: BrowserPage
  readonly timer?: ReturnType<typeof setTimeout>
}

const offerKey = (turnId: string, callId: string): string => `${turnId}\u0000${callId}`

export function createTurnPages(options: TurnPagesOptions): TurnPages {
  let entries: ReadonlyMap<string, Entry> = new Map()
  let offers: ReadonlyMap<string, SendScope> = new Map()

  const without = <V>(map: ReadonlyMap<string, V>, drop: (key: string) => boolean) =>
    new Map([...map].filter(([key]) => !drop(key)))

  const arm = (turnId: string): void => {
    const entry = entries.get(turnId)
    if (entry === undefined) return
    clearTimeout(entry.timer)
    const timer = setTimeout(() => {
      void end(turnId)
    }, options.idleMs)
    timer.unref()
    entries = new Map(entries).set(turnId, { ...entry, timer })
  }

  async function end(turnId: string): Promise<void> {
    const entry = entries.get(turnId)
    entries = without(entries, (key) => key === turnId)
    offers = without(offers, (key) => key.startsWith(`${turnId}\u0000`))
    if (entry === undefined) return
    clearTimeout(entry.timer)
    const page = await entry.page.catch(() => undefined)
    await page?.close().catch(() => undefined)
  }

  return {
    get(turnId, open) {
      const known = entries.get(turnId)
      if (known !== undefined) {
        arm(turnId)
        return known.page
      }
      const page = open()
      entries = new Map(entries).set(turnId, { page })
      arm(turnId)
      page.then(
        (opened) => {
          const entry = entries.get(turnId)
          if (entry?.page === page)
            entries = new Map(entries).set(turnId, { ...entry, open: opened })
        },
        () => {
          const entry = entries.get(turnId)
          if (entry?.page === page) {
            clearTimeout(entry.timer)
            entries = without(entries, (key) => key === turnId)
          }
        },
      )
      return page
    },
    current: (turnId) => entries.get(turnId)?.open,
    end,
    async endAll() {
      await Promise.all([...entries.keys()].map((turnId) => end(turnId)))
    },
    forget() {
      for (const entry of entries.values()) clearTimeout(entry.timer)
      entries = new Map()
      offers = new Map()
    },
    offer(turnId, callId, scope) {
      const key = offerKey(turnId, callId)
      offers =
        scope === undefined ? without(offers, (k) => k === key) : new Map(offers).set(key, scope)
    },
    takeOffer(turnId, callId) {
      const key = offerKey(turnId, callId)
      const scope = offers.get(key)
      offers = without(offers, (k) => k === key)
      return scope
    },
  }
}
