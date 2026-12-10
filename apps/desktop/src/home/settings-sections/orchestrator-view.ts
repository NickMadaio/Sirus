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
export function statusOf(info: OrchestratorInfo): 'ready' | 'missing' | 'unsupported' | 'too_old' {
  if (!info.supported) return 'unsupported'
  if (!info.installed) return 'missing'
  return info.needsNewerOllama === true ? 'too_old' : 'ready'
}

/** What stops the orchestrator from working at all, as the + menu says it. */
export type Block = 'not_installed' | 'too_old' | 'unsupported'

export const BLOCK_TEXT: Readonly<Record<Block, string>> = {
  not_installed: 'Not installed — get it in Settings',
  too_old: 'Needs Ollama 0.35+',
  unsupported: 'Needs Ollama',
}

/** Why the switch cannot be used, or nothing when it can (or the core has not said yet). */
export function blockOf(info: OrchestratorInfo | null): Block | undefined {
  if (info === null) return undefined
  const status = statusOf(info)
  if (status === 'missing') return 'not_installed'
  if (status === 'unsupported' || status === 'too_old') return status
  return undefined
}

/** The line under the switch: the saved choice, or what "no choice" does. */
export function switchSub(saved: boolean | undefined, on: boolean): string {
  if (saved === undefined) return 'Auto (on when installed)'
  return on ? 'On for new chats' : 'Off: one model runs everything'
}

const percent = (value: number): string => `${String(Math.round(value * 100))}%`

/** One line for a finished test: what it picked, how sure, how long it took. */
export function testLine(result: OrchestratorTest): string {
  if (!result.ok) return result.error
  const { skill, role } = result
  const ask = result.clarify ? ' It would ask you something first.' : ''
  return `${result.model} chose ${skill.choice} (${percent(skill.confidence)}) on a ${role.choice} model (${percent(role.confidence)}), in ${String(result.ms)} ms.${ask}`
}
