import { useLayoutEffect, useState } from 'preact/hooks'
import { useAnchoredMenu } from './composer-menu.js'

/** How long a deleted row takes to fold away (styles/chat-actions.css uses the same value). */
export const LEAVE_MS = 180

const EDGE = 8
const GAP = 6

const pause = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms)
  })

/** Waits for a row's exit animation; no wait at all when the person asked for less motion. */
export function waitForLeave(): Promise<void> {
  const reduced =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  return reduced ? Promise.resolve() : pause(LEAVE_MS)
}

/** Ids in `ids` that were not in `known`. Nothing is new on the first load (`known` is null). */
export function freshIds(known: ReadonlySet<string> | null, ids: readonly string[]): string[] {
  return known === null ? [] : ids.filter((id) => !known.has(id))
}

export interface FloatingPlace {
  readonly left: number
  readonly top?: number
  readonly bottom?: number
}

interface AnchorBox {
  readonly top: number
  readonly bottom: number
  readonly right: number
}

/**
 * Pure: where a fixed-position popover goes. Right edges line up, it flips above when there is no
 * room below, and it never leaves the window sideways.
 */
export function placeFloating(
  anchor: AnchorBox,
  viewport: { readonly width: number; readonly height: number },
  size: { readonly width: number; readonly height: number },
): FloatingPlace {
  const maxLeft = Math.max(EDGE, viewport.width - EDGE - size.width)
  const left = Math.max(EDGE, Math.min(anchor.right - size.width, maxLeft))
  const fitsBelow = anchor.bottom + GAP + size.height <= viewport.height - EDGE
  return fitsBelow
    ? { left, top: anchor.bottom + GAP }
    : { left, bottom: viewport.height - anchor.top + GAP }
}

export function styleOf(place: FloatingPlace | undefined): string | undefined {
  if (place === undefined) return undefined
  const side =
    place.top === undefined ? `bottom:${String(place.bottom ?? 0)}px` : `top:${String(place.top)}px`
  return `left:${String(place.left)}px;${side}`
}

/**
 * The state behind one chat's actions: the ⋯ menu (the composer menus' hook) and the delete
 * confirmation. A row and the thread header each own one.
 */
export function useChatActions(size: { readonly width: number; readonly height: number }) {
  const menu = useAnchoredMenu({
    items: '[role="menuitem"]',
    selected: () => false,
    clear: '.sidebar',
  })
  const [confirming, setConfirming] = useState(false)
  const [place, setPlace] = useState<FloatingPlace | undefined>(undefined)

  useLayoutEffect(() => {
    const anchor = menu.root.current
    if (!(menu.open || confirming) || anchor === null) return
    setPlace(
      placeFloating(
        anchor.getBoundingClientRect(),
        { width: window.innerWidth, height: window.innerHeight },
        size,
      ),
    )
  }, [menu.open, confirming])

  return {
    menu,
    confirming,
    style: styleOf(place),
    /** Open the menu (the right-click path); a menu that is already open stays as it is. */
    openMenu: (): void => {
      if (!menu.open) menu.toggle()
    },
    askDelete: (): void => {
      menu.close(false)
      setConfirming(true)
    },
    cancel: (): void => {
      setConfirming(false)
      menu.trigger.current?.focus()
    },
    done: (): void => {
      setConfirming(false)
    },
  }
}

export type ChatActions = ReturnType<typeof useChatActions>
