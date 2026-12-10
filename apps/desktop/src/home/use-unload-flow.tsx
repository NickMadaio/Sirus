import { useEffect, useRef, useState } from 'preact/hooks'
import type { JSX } from 'preact'
import { ConfirmPopover } from './confirm-popover.js'
import {
  confirmBody,
  confirmTitle,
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
  /** Unload now when every model is SIRUS's own; otherwise ask once first. */
  readonly request: (target: UnloadTarget) => void
  /** A right-click on a loaded model's row: opens a small menu with Unload. */
  readonly openMenu: (event: MouseEvent, name: string, owned: boolean) => void
  /** Where the button sits, for a popover that opens from it. */
  readonly pointOf: (element: Element) => Point
  /** The menu or question being shown; render it once, anywhere in the component. */
  readonly view: JSX.Element | null
}

function RowMenu(props: {
  readonly style: string
  readonly onUnload: () => void
  readonly onClose: () => void
}) {
  const root = useRef<HTMLUListElement>(null)
  const { onClose } = props
  useEffect(() => {
    root.current?.querySelector('button')?.focus()
    const outside = (event: Event): void => {
      if (event.target instanceof Node && root.current?.contains(event.target) !== true) onClose()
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
        if (event.key !== 'Escape') return
        event.stopPropagation()
        event.preventDefault()
        onClose()
      }}
    >
      <li role="none">
        <button type="button" role="menuitem" class="opt" onClick={props.onUnload}>
          Unload
        </button>
      </li>
    </ul>
  )
}

/**
 * The shared unload gesture: a button or a right-click asks, a model SIRUS did not load gets one
 * question first, and only then does `run` get called, with `confirmed` set to say the user agreed.
 */
export function useUnloadFlow(
  run: (names: readonly string[], confirmed: boolean) => void,
): UnloadFlow {
  const [overlay, setOverlay] = useState<Overlay | null>(null)
  const close = (): void => {
    setOverlay(null)
  }
  const request = (target: UnloadTarget): void => {
    if (target.allOwned) {
      close()
      run(target.names, false)
      return
    }
    setOverlay({ kind: 'confirm', target })
  }
  const viewport = () => ({ width: window.innerWidth, height: window.innerHeight })
  let view: JSX.Element | null = null
  if (overlay?.kind === 'menu') {
    const { target } = overlay
    view = (
      <RowMenu
        style={pointStyle(target.at, MENU, viewport())}
        onClose={close}
        onUnload={() => {
          request(target)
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
        onCancel={close}
        onConfirm={() => {
          close()
          run(target.names, true)
        }}
      />
    )
  }
  return {
    request,
    view,
    pointOf: (element) => {
      const box = element.getBoundingClientRect()
      return { x: box.left, y: box.bottom + 6 }
    },
    openMenu: (event, name, owned) => {
      event.preventDefault()
      event.stopPropagation()
      setOverlay({
        kind: 'menu',
        target: { names: [name], allOwned: owned, at: { x: event.clientX, y: event.clientY } },
      })
    },
  }
}
