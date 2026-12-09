import { useRef, useState } from 'preact/hooks'
import { bridge } from '../ui/bridge.js'
import { IDLE, dragStep, type DragInput, type DragResult, type DragState } from './drag-step.js'

interface Offset {
  readonly dx: number
  readonly dy: number
}

/**
 * Sends drag offsets to the shell at most once per frame; the latest offset wins.
 * Offsets are absolute (from the press point), so dropping in-between ones is safe.
 */
function createMoveSender(): { readonly send: (o: Offset) => void; readonly flush: () => void } {
  let pending: Offset | undefined
  let frame: number | undefined
  const flush = (): void => {
    if (frame !== undefined) cancelAnimationFrame(frame)
    frame = undefined
    const next = pending
    pending = undefined
    if (next !== undefined) bridge().drag?.move(next.dx, next.dy)
  }
  const send = (offset: Offset): void => {
    pending = offset
    frame ??= requestAnimationFrame(flush)
  }
  return { send, flush }
}

export interface BubbleDragHandlers {
  readonly dragging: boolean
  readonly onPointerDown: (event: PointerEvent) => void
  readonly onPointerMove: (event: PointerEvent) => void
  readonly onPointerUp: (event: PointerEvent) => void
  readonly onPointerCancel: (event: PointerEvent) => void
}

/**
 * Pointer handling for the orb: a click opens the chat bar, a drag moves the window.
 * Pointer capture stays on the orb for the whole gesture, so moves keep arriving even
 * if the window lags a frame behind the cursor.
 */
export function useBubbleDrag(onClick: () => void): BubbleDragHandlers {
  const state = useRef<DragState>(IDLE)
  const sender = useRef(createMoveSender())
  const [dragging, setDragging] = useState(false)

  const apply = (result: DragResult): void => {
    state.current = result.state
    const offset = { dx: result.dx ?? 0, dy: result.dy ?? 0 }
    if (result.effect === 'start-drag') {
      setDragging(true)
      bridge().drag?.begin()
      sender.current.send(offset)
    }
    if (result.effect === 'drag-move') sender.current.send(offset)
    if (result.effect === 'end-drag') {
      sender.current.flush()
      bridge().drag?.end()
      setDragging(false)
    }
    if (result.effect === 'click') onClick()
  }
  const feed = (input: DragInput): void => {
    apply(dragStep(state.current, input))
  }

  return {
    dragging,
    onPointerDown: (event) => {
      ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
      feed({ type: 'down', x: event.screenX, y: event.screenY })
    },
    onPointerMove: (event) => {
      feed({ type: 'move', x: event.screenX, y: event.screenY })
    },
    onPointerUp: () => {
      feed({ type: 'up' })
    },
    onPointerCancel: () => {
      feed({ type: 'cancel' })
    },
  }
}
