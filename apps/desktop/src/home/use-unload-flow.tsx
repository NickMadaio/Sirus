import { useEffect, useRef, useState } from 'preact/hooks'
import type { JSX } from 'preact'
import { ConfirmPopover } from './confirm-popover.js'
import {
  confirmBody,
  confirmTitle,
  keyboardPoint,
  pointStyle,
  type Point,
  type UnloadTarget,
} from './unload-flow.js'

const POPOVER = { width: 252, height: 170 }
const MENU = { width: 168, height: 48 }

type Overlay =
  | { readonly kind: 'menu'; readonly target: UnloadTarget }
  | { readonly kind: 'confirm'; readonly target: UnloadTarget }

export interface UnloadFlow {
  /** Unload now when every model is SIRUS's own; otherwise ask once first. Ignored while busy. */
  readonly request: (target: UnloadTarget) => void
  /** The core said another app loaded it: show the question now. */
  readonly reask: (name: string) => void
  /** A right-click (or the menu key) on a loaded model's row: opens a small menu with Unload. */
  readonly openMenu: (event: MouseEvent, name: string, owned: boolean) => void
  /** Where the button sits, for a popover that opens from it. Remembers it to give focus back. */
  readonly pointOf: (element: HTMLElement) => Point
  /** The menu or question being shown; render it once, anywhere in the component. */
  readonly view: JSX.Element | null
}

function RowMenu(props: {
  readonly style: string
  readonly disabled: boolean
  readonly onUnload: () => void
  readonly onClose: (restoreFocus: boolean) => void
}) {
  const root = useRef<HTMLUListElement>(null)
  const { onClose } = props
  useEffect(() => {
    root.current?.querySelector('button')?.focus()
    const outside = (event: Event): void => {
      if (event.target instanceof Node && root.current?.contains(event.target) !== true) {
        onClose(false)
      }
    }
    document.addEventListener('pointerdown', outside)
    return () => {
      document.removeEventListener('pointerdown', outside)
    }
  }, [])
  return (
    <ul
      ref={root}
      class="menu chat-menu"
      role="menu"
      aria-label="Model actions"
      style={props.style}
      onKeyDown={(event) => {
        if (event.key === 'Tab') {
          onClose(false)
        } else if (event.key === 'Escape') {
          event.stopPropagation()
          event.preventDefault()
          onClose(true)
        }
      }}
      onFocusOut={(event) => {
        const next = event.relatedTarget
        if (next instanceof Node && root.current?.contains(next) !== true) onClose(false)
      }}
    >
      <li role="none">
        <button
          type="button"
          role="menuitem"
          class="opt"
          disabled={props.disabled}
          onClick={props.onUnload}
        >
          Unload
        </button>
      </li>
    </ul>
  )
}

/**
 * The shared unload gesture: a button or a right-click asks, a model SIRUS did not load gets one
 * question first, and only then does `run` get called, with `confirmed` set to say the user agreed.
 * While `busy`, nothing starts. Focus goes back to what opened the menu or question.
 */
export function useUnloadFlow(
  run: (names: readonly string[], confirmed: boolean) => void,
  options: { readonly busy?: boolean } = {},
): UnloadFlow {
  const busy = options.busy === true
  const [overlay, setOverlay] = useState<Overlay | null>(null)
  const invoker = useRef<HTMLElement | null>(null)
  const lastAt = useRef<Point | undefined>(undefined)
  const submitted = useRef(false)

  const close = (restoreFocus: boolean): void => {
    setOverlay(null)
    const element = invoker.current
    if (restoreFocus && element?.isConnected === true) element.focus()
  }
  const ask = (target: UnloadTarget): void => {
    lastAt.current = target.at ?? lastAt.current
    if (target.allOwned) {
      close(false)
      run(target.names, false)
      return
    }
    submitted.current = false
    setOverlay({ kind: 'confirm', target: { ...target, at: target.at ?? lastAt.current } })
  }
  const viewport = () => ({ width: window.innerWidth, height: window.innerHeight })
  let view: JSX.Element | null = null
  if (overlay?.kind === 'menu') {
    const { target } = overlay
    view = (
      <RowMenu
        style={pointStyle(target.at, MENU, viewport())}
        disabled={busy}
        onClose={close}
        onUnload={() => {
          if (!busy) ask(target)
        }}
      />
    )
  } else if (overlay?.kind === 'confirm') {
    const { target } = overlay
    view = (
      <ConfirmPopover
        title={confirmTitle(target)}
        body={confirmBody(target)}
        confirmLabel="Unload"
        style={pointStyle(target.at, POPOVER, viewport())}
        onCancel={(restore) => {
          close(restore !== false)
        }}
        onConfirm={() => {
          if (submitted.current) return
          submitted.current = true
          close(true)
          run(target.names, true)
        }}
      />
    )
  }
  return {
    request: (target) => {
      if (!busy) ask(target)
    },
    reask: (name) => {
      ask({ names: [name], allOwned: false, at: lastAt.current })
    },
    view,
    pointOf: (element) => {
      invoker.current = element
      const box = element.getBoundingClientRect()
      const at = { x: box.left, y: box.bottom + 6 }
      lastAt.current = at
      return at
    },
    openMenu: (event, name, owned) => {
      event.preventDefault()
      event.stopPropagation()
      const row = event.currentTarget instanceof HTMLElement ? event.currentTarget : null
      invoker.current = row?.querySelector('button') ?? row
      const at =
        row !== null && (event.detail === 0 || (event.clientX === 0 && event.clientY === 0))
          ? keyboardPoint(row.getBoundingClientRect())
          : { x: event.clientX, y: event.clientY }
      lastAt.current = at
      setOverlay({ kind: 'menu', target: { names: [name], allOwned: owned, at } })
    },
  }
}
