/**
 * Drag logic for the floating bubble, kept pure so it can be tested.
 *
 * Why this exists: in the spike, dragging the bubble was broken, because the
 * window drag started on pointerdown and swallowed the click that opens the
 * chat bar. The fix is a movement threshold: a press that moves less than
 * `DRAG_THRESHOLD` px is a click; one that moves further becomes a drag, and
 * only then is the shell asked to start dragging the window (Tauri's
 * `startDragging`, wired later through `window.__SIRUS__.startDrag`).
 */

export const DRAG_THRESHOLD = 5

export type DragState =
  | { readonly phase: 'idle' }
  | { readonly phase: 'pressed'; readonly x: number; readonly y: number }
  | { readonly phase: 'dragging' }

export type DragInput =
  | { readonly type: 'down'; readonly x: number; readonly y: number }
  | { readonly type: 'move'; readonly x: number; readonly y: number }
  | { readonly type: 'up' }
  | { readonly type: 'cancel' }

export type DragEffect = 'none' | 'start-drag' | 'click' | 'end-drag'

export interface DragResult {
  readonly state: DragState
  readonly effect: DragEffect
}

export const IDLE: DragState = { phase: 'idle' }

export function dragStep(
  state: DragState,
  input: DragInput,
  threshold = DRAG_THRESHOLD,
): DragResult {
  switch (input.type) {
    case 'down':
      return { state: { phase: 'pressed', x: input.x, y: input.y }, effect: 'none' }
    case 'move': {
      if (state.phase !== 'pressed') return { state, effect: 'none' }
      const moved = Math.hypot(input.x - state.x, input.y - state.y)
      return moved >= threshold
        ? { state: { phase: 'dragging' }, effect: 'start-drag' }
        : { state, effect: 'none' }
    }
    case 'up':
      if (state.phase === 'pressed') return { state: IDLE, effect: 'click' }
      return { state: IDLE, effect: state.phase === 'dragging' ? 'end-drag' : 'none' }
    case 'cancel':
      return { state: IDLE, effect: 'none' }
  }
}
