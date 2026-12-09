/**
 * Drag logic for the floating bubble, kept pure so it can be tested.
 *
 * A press that moves less than `DRAG_THRESHOLD` px is a click (it opens the chat
 * bar); one that moves further becomes a drag. While dragging, every move reports
 * its offset from the press point, and the shell places the window at its start
 * position plus that offset (`bubble_drag_move` in `src-tauri/src/bubble_drag.rs`).
 *
 * Why not hand the gesture to the OS (`startDragging`): the spike did that on
 * pointerdown, which swallowed the click; doing it after the threshold arrives too
 * late for AppKit on a non-activating panel, so the drag never started.
 */

export const DRAG_THRESHOLD = 5

export type DragState =
  | { readonly phase: 'idle' }
  | { readonly phase: 'pressed'; readonly x: number; readonly y: number }
  | { readonly phase: 'dragging'; readonly x: number; readonly y: number }

export type DragInput =
  | { readonly type: 'down'; readonly x: number; readonly y: number }
  | { readonly type: 'move'; readonly x: number; readonly y: number }
  | { readonly type: 'up' }
  | { readonly type: 'cancel' }

export type DragEffect = 'none' | 'start-drag' | 'drag-move' | 'click' | 'end-drag'

export interface DragResult {
  readonly state: DragState
  readonly effect: DragEffect
  /** Offset from the press point, set on `start-drag` and `drag-move`. */
  readonly dx?: number
  readonly dy?: number
}

export const IDLE: DragState = { phase: 'idle' }

function onMove(state: DragState, x: number, y: number, threshold: number): DragResult {
  if (state.phase === 'idle') return { state, effect: 'none' }
  const dx = x - state.x
  const dy = y - state.y
  if (state.phase === 'dragging') return { state, effect: 'drag-move', dx, dy }
  return Math.hypot(dx, dy) >= threshold
    ? { state: { phase: 'dragging', x: state.x, y: state.y }, effect: 'start-drag', dx, dy }
    : { state, effect: 'none' }
}

export function dragStep(
  state: DragState,
  input: DragInput,
  threshold = DRAG_THRESHOLD,
): DragResult {
  switch (input.type) {
    case 'down':
      return { state: { phase: 'pressed', x: input.x, y: input.y }, effect: 'none' }
    case 'move':
      return onMove(state, input.x, input.y, threshold)
    case 'up':
      if (state.phase === 'pressed') return { state: IDLE, effect: 'click' }
      return { state: IDLE, effect: state.phase === 'dragging' ? 'end-drag' : 'none' }
    case 'cancel':
      return { state: IDLE, effect: state.phase === 'dragging' ? 'end-drag' : 'none' }
  }
}
