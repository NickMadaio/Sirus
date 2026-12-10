import type { RefObject } from 'preact'
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { nextIndex, placeMenu, type MenuPlacement } from './model-menu.js'

/** Matches the 8px gap in `.menu` (styles/composer.css). */
const MENU_GAP = 8

export interface MenuOptions {
  /** Selector for the focusable rows inside the popover. */
  readonly items: string
  /** Attribute test for the row that should take focus first. */
  readonly selected: (row: HTMLElement) => boolean
  /** The ancestor whose top edge the popover must clear. */
  readonly clear: string
}

function measure(anchor: HTMLElement, clear: string): MenuPlacement {
  const box = anchor.getBoundingClientRect()
  const clearTop = anchor.closest(clear)?.getBoundingClientRect().top
  return placeMenu(
    {
      left: box.left,
      top: box.top,
      bottom: box.bottom,
      ...(clearTop === undefined ? {} : { clearTop }),
    },
    { width: window.innerWidth, height: window.innerHeight },
  )
}

/** The inline style that puts a popover where `placeMenu` said. */
export function styleFor(placement: MenuPlacement | undefined): string | undefined {
  if (placement === undefined) return undefined
  const base = `max-height:${String(placement.maxHeight)}px;width:${String(placement.width)}px;margin-left:${String(placement.shiftX)}px`
  return placement.up ? `${base};bottom:calc(100% + ${String(placement.lift + MENU_GAP)}px)` : base
}

export function usePlacement(
  open: boolean,
  root: RefObject<HTMLDivElement | null>,
  clear: string,
  onPlaced: () => void,
): MenuPlacement | undefined {
  const [placement, setPlacement] = useState<MenuPlacement | undefined>(undefined)
  useLayoutEffect(() => {
    if (!open || root.current === null) return
    setPlacement(measure(root.current, clear))
    onPlaced()
  }, [open])
  useEffect(() => {
    if (!open) return undefined
    const resize = (): void => {
      if (root.current !== null) setPlacement(measure(root.current, clear))
    }
    window.addEventListener('resize', resize)
    return () => {
      window.removeEventListener('resize', resize)
    }
  }, [open])
  return placement
}

/** Closes on a pointer-down outside the root, and when focus (Tab) leaves it. */
export function useOutsideClose(
  open: boolean,
  root: RefObject<HTMLDivElement | null>,
  close: () => void,
): void {
  useEffect(() => {
    if (!open) return undefined
    const outside = (event: Event): void => {
      if (event.target instanceof Node && root.current?.contains(event.target) !== true) close()
    }
    const leave = (event: FocusEvent): void => {
      const next = event.relatedTarget
      if (!(next instanceof Node) || root.current?.contains(next) !== true) close()
    }
    const node = root.current
    document.addEventListener('pointerdown', outside)
    node?.addEventListener('focusout', leave)
    return () => {
      document.removeEventListener('pointerdown', outside)
      node?.removeEventListener('focusout', leave)
    }
  }, [open])
}

/**
 * Shared popover behaviour for the composer's menus: open state, placement that stays inside the
 * window, outside-click, focus-out and Escape to close (focus back on the trigger), and roving
 * arrow focus.
 */
/**
 * Spread on the trigger and the list: a mouse press keeps focus where it is. WebKit does not
 * focus a button on click, so without this the press drops focus to nothing, which a menu reads
 * as "focus left" and closes before the click lands (and the chat bar re-focuses its field).
 */
function holdFocus(event: Event): void {
  event.preventDefault()
}

export function useAnchoredMenu(options: MenuOptions) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLUListElement>(null)

  const rows = (): HTMLElement[] =>
    Array.from(list.current?.querySelectorAll<HTMLElement>(options.items) ?? [])

  const close = (restoreFocus: boolean): void => {
    setOpen(false)
    if (restoreFocus) trigger.current?.focus()
  }

  const placement = usePlacement(open, root, options.clear, () => {
    const all = rows()
    all[Math.max(all.findIndex(options.selected), 0)]?.focus()
  })
  useOutsideClose(open, root, () => {
    setOpen(false)
  })

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') {
      event.stopPropagation()
      close(true)
      return
    }
    const all = rows()
    const active = document.activeElement
    if (event.key === 'Enter' && active instanceof HTMLElement) {
      if (all.includes(active)) {
        event.preventDefault()
        active.click()
      }
      return
    }
    const target = nextIndex(event.key, all.indexOf(active as HTMLElement), all.length)
    if (target === undefined) return
    event.preventDefault()
    all[target]?.focus()
  }

  return {
    open,
    root,
    trigger,
    list,
    placement,
    style: styleFor(placement),
    toggle: (): void => {
      setOpen((v) => !v)
    },
    close,
    onKeyDown,
    holdFocus,
  }
}
