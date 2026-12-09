import { Bubble } from './bubble/Bubble.js'
import type { BubbleMode } from './bubble/bubble-state.js'
import { boot } from './core/boot.js'
import './styles/index.css'

const MODES: readonly string[] = ['idle', 'working', 'needs-you', 'done']

/** `?mode=working` pins the orb's look, for demos and screenshots. */
function pinned(params: URLSearchParams): BubbleMode | undefined {
  const mode = params.get('mode')
  return mode !== null && MODES.includes(mode) ? (mode as BubbleMode) : undefined
}

void boot((store, params) => {
  void store.refresh()
  store.connect()
  return <Bubble store={store} forced={pinned(params)} />
})
