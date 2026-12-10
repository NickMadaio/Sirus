import type { OrchestratorInfo, OrchestratorTest } from '@sirus/app-api'

/** The download size as the button says it; nothing when the size is not known. */
export function sizeLabel(approxMb: number): string {
  if (approxMb <= 0) return ''
  return approxMb >= 1000 ? `~${(approxMb / 1000).toFixed(1)} GB` : `~${String(approxMb)} MB`
}

/** The label of the "Get it" button. */
export function getLabel(info: OrchestratorInfo): string {
  const size = sizeLabel(info.approxMb)
  return size === '' ? 'Get it' : `Get it (${size})`
}

/** Where the decision model stands, in a word, for the tile's badge. */
export function statusOf(info: OrchestratorInfo): 'ready' | 'missing' | 'unsupported' {
  if (!info.supported) return 'unsupported'
  return info.installed ? 'ready' : 'missing'
}

const percent = (value: number): string => `${String(Math.round(value * 100))}%`

/** One line for a finished test: what it picked, how sure, how long it took. */
export function testLine(result: OrchestratorTest): string {
  if (!result.ok) return result.error
  const { skill, role } = result
  const ask = result.clarify ? ' It would ask you something first.' : ''
  return `${result.model} chose ${skill.choice} (${percent(skill.confidence)}) on a ${role.choice} model (${percent(role.confidence)}), in ${String(result.ms)} ms.${ask}`
}
