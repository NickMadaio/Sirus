import type { RouteRecord } from '@sirus/contracts'

/** The decision model's short name: `tev1:0.8b` is `tev1`. */
const shortName = (name: string): string => name.split(':')[0]?.split('/').pop() ?? name

const percent = (value: number): string => `${String(Math.round(value * 100))}%`

/**
 * The chip's text and hover title. `model` is the model that actually ran (the turn's model),
 * which can differ from the one the route first chose, so the chip never names a model that did
 * not run.
 */
export function chipParts(
  route: RouteRecord,
  model: string,
): { readonly text: string; readonly title: string } {
  if (route.by === 'rules') {
    const why = route.reason === undefined ? '' : ` (${route.reason})`
    return { text: `Rules → ${route.skill} · ${model}`, title: `Rules picked ${route.skill}${why}` }
  }
  const decider = route.decider ?? 'The orchestrator'
  const sure = route.confidence === undefined ? '' : ` · ${percent(route.confidence)}`
  const shown = route.decider === undefined ? decider : shortName(route.decider)
  const title =
    route.confidence === undefined
      ? `Routed by ${decider} → ${route.skill} on ${model}`
      : `Routed by ${decider} → ${route.skill} on ${model} (${percent(route.confidence)})`
  return { text: `◆ ${shown} → ${route.skill} · ${model}${sure}`, title }
}
