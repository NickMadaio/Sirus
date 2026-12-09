import type { TurnView } from '../state/turn-view.js'

/** Words of the answer arriving now, before the final answer replaces them. */
export function isStreaming(view: Pick<TurnView, 'answer' | 'draft'>): boolean {
  return view.answer === null && view.draft !== ''
}
