import type { TurnView } from '../state/turn-view.js'
import { chipParts } from './route-chip.js'

/**
 * Who routed this turn and where it went, at the top of the reply: the orchestrator's pick with
 * its confidence, or the plain rules and (on hover) why. Nothing when the turn was not routed.
 */
export function RouteChip({ view }: { readonly view: Pick<TurnView, 'route' | 'model'> }) {
  if (view.route === undefined) return null
  const { text, title } = chipParts(view.route, view.model)
  return (
    <p
      class={`route-chip route-chip-${view.route.by}`}
      aria-label="How this turn was routed"
      title={title}
    >
      {text}
    </p>
  )
}
