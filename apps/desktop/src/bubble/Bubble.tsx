import type { Store } from '../state/store.js'
import { bridge } from '../ui/bridge.js'
import { CheckIcon } from '../ui/icons.js'
import { bubbleView, type BubbleMode } from './bubble-state.js'
import { useBubbleDrag } from './use-bubble-drag.js'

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
  const view = bubbleView(store.sessions.value, Date.now())
  const mode = forced ?? view.mode
  const { dragging, ...pointer } = useBubbleDrag(openChatBar)

  return (
    <div class={`bubble-root bubble-${mode}${dragging ? ' bubble-dragging' : ''}`}>
      <button
        type="button"
        class="orb"
        aria-label={LABEL[mode]}
        onPointerDown={pointer.onPointerDown}
        onPointerMove={pointer.onPointerMove}
        onPointerUp={pointer.onPointerUp}
        onPointerCancel={pointer.onPointerCancel}
        onClick={(event) => {
          // Keyboard activation only (detail 0); pointer clicks go through useBubbleDrag.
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
