import type { TurnEventOf } from '@sirus/contracts'
import { formatDuration, plural } from './format.js'
import type { Style } from './style.js'

/** The closing line: what the turn cost, in numbers. */
export function statsLine(result: TurnEventOf<'final'>['result'], style: Style): string {
  const { stats, ending } = result
  const parts = [
    plural(stats.steps, 'step'),
    plural(stats.toolCalls, 'tool call'),
    plural(stats.repairs, 'repair'),
    `${String(stats.promptTokens + stats.evalTokens)} tokens`,
    formatDuration(stats.durationMs),
    ending,
  ]
  return style.dim(`· ${parts.join(' · ')}`)
}

/** The answer, any sources and assumptions, then the stats line. */
export function renderFinal(event: TurnEventOf<'final'>, style: Style): string {
  const { result } = event
  const sources = result.sources.map(
    (source) => `  [${String(source.n)}] ${source.title} ${style.dim(source.location)}`,
  )
  const assumptions = result.assumptions.map((text) => `  - ${text}`)
  const missed = result.ending === 'answered' ? result.couldNotDo : []
  const sections = [
    result.summary,
    sources.length === 0 ? '' : `${style.bold('Sources')}\n${sources.join('\n')}`,
    assumptions.length === 0 ? '' : `${style.bold('Assumptions')}\n${assumptions.join('\n')}`,
    missed.length === 0
      ? ''
      : `${style.yellow('Could not do')}\n${missed.map((text) => `  - ${text}`).join('\n')}`,
    statsLine(result, style),
  ]
  return `${sections.filter((section) => section !== '').join('\n')}\n`
}
