import { useRef, useState } from 'preact/hooks'
import type { Store } from '../state/store.js'
import { bridge } from '../ui/bridge.js'
import { CheckIcon } from '../ui/icons.js'
import { bubbleView, type BubbleMode } from './bubble-state.js'
import { IDLE, dragStep, type DragInput, type DragState } from './drag-step.js'

const LABEL: Readonly<Record<BubbleMode, string>> = {
  idle: 'SIRUS is idle',
  working: 'SIRUS is working',
  'needs-you': 'SIRUS needs you',
  done: 'SIRUS finished',
}

function openChatBar(): void {
  const open = bridge().showChatBar
  if (open !== undefined) open()
  else window.location.assign(`chatbar.html${window.location.search}`)
}

/** The 72px floating orb: state only, hover for the latest progress line. */
export function Bubble({
  store,
  forced,
}: {
  readonly store: Store
  readonly forced?: BubbleMode | undefined
}) {
  const drag = useRef<DragState>(IDLE)
  const [dragging, setDragging] = useState(false)
  const view = bubbleView(store.sessions.value, Date.now())
  const mode = forced ?? view.mode

  const feed = (event: PointerEvent, input: DragInput): void => {
    const result = dragStep(drag.current, input)
    drag.current = result.state
    if (result.effect === 'start-drag') {
      // Hand the gesture to the OS window drag; our pointer capture must go first.
      const target = event.currentTarget as HTMLElement
      if (target.hasPointerCapture(event.pointerId)) target.releasePointerCapture(event.pointerId)
      setDragging(true)
      bridge().startDrag?.()
    }
    if (result.effect === 'click') openChatBar()
    // After a hand-off the OS may send a cancel instead of an up, so both end the drag.
    if (result.effect === 'end-drag' || input.type === 'cancel') setDragging(false)
  }

  return (
    <div class={`bubble-root bubble-${mode}${dragging ? ' bubble-dragging' : ''}`}>
      <button
        type="button"
        class="orb"
        aria-label={LABEL[mode]}
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId)
          feed(event, { type: 'down', x: event.screenX, y: event.screenY })
        }}
        onPointerMove={(event) => {
          feed(event, { type: 'move', x: event.screenX, y: event.screenY })
        }}
        onPointerUp={(event) => {
          feed(event, { type: 'up' })
        }}
        onPointerCancel={(event) => {
          feed(event, { type: 'cancel' })
        }}
        onClick={(event) => {
          // Keyboard activation only (detail 0); pointer clicks go through dragStep above.
          if (event.detail === 0) openChatBar()
        }}
      >
        <span class="orb-glow" aria-hidden="true" />
        <span class="orb-ring-anim" aria-hidden="true" />
        <span class="orb-core" aria-hidden="true">
          {mode === 'done' && <CheckIcon size={22} />}
        </span>
        {mode === 'needs-you' && <span class="orb-badge" aria-hidden="true" />}
      </button>
      <p class="bubble-tip" role="status" aria-live="polite">
        {view.line}
      </p>
    </div>
  )
}
