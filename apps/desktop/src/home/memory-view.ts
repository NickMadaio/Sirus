import type { ModelSummary, SystemMemory } from '@sirus/app-api'
import { formatBytes } from '../state/selectors.js'

/** The memory bar: how much of the machine's RAM each group holds, in whole percents. */
export interface MemoryBar {
  readonly sirusPct: number
  readonly otherPct: number
  readonly freePct: number
}

const clampPct = (value: number): number => Math.max(0, Math.min(100, value))

/** Pure: shares of the total for SIRUS's models, other apps' models, and what is free. */
export function memoryBar(memory: SystemMemory): MemoryBar {
  const total = Math.max(1, memory.totalBytes)
  const sirusPct = clampPct(Math.round((memory.sirusBytes / total) * 100))
  const otherPct = clampPct(Math.round((memory.otherBytes / total) * 100))
  const freePct = clampPct(Math.round((memory.availableBytes / total) * 100))
  return { sirusPct, otherPct, freePct: Math.min(freePct, 100 - sirusPct - otherPct) }
}

/** One plain line under the bar. */
export function memorySummary(memory: SystemMemory): string {
  return (
    `${formatBytes(memory.availableBytes)} free of ${formatBytes(memory.totalBytes)} · ` +
    `SIRUS ${formatBytes(memory.sirusBytes)} · other apps ${formatBytes(memory.otherBytes)}`
  )
}

/** How a model stands for loading, for a picker row: size and whether it would fit now. */
export interface FitHint {
  readonly text: string
  readonly fits: boolean | undefined
}

/** Pure: nothing for a loaded model; for the rest the size, and "fits" or "won't fit". */
export function fitHint(model: ModelSummary): FitHint | undefined {
  if (model.loaded) return undefined
  const size = formatBytes(model.sizeBytes)
  if (model.loadFit === undefined) return { text: size, fits: undefined }
  const needs = formatBytes(model.loadFit.needsBytes)
  return model.loadFit.fits
    ? { text: `${size} · needs ~${needs}, fits`, fits: true }
    : { text: `${size} · needs ~${needs}, won't fit now`, fits: false }
}

/** Whether SIRUS may offer to unload this loaded model: only one it loaded itself. */
export const canUnload = (owner: 'sirus' | 'other'): boolean => owner === 'sirus'

/** The owner as words for the list ("SIRUS" or "another app"). */
export const ownerLabel = (owner: 'sirus' | 'other'): string =>
  owner === 'sirus' ? 'Loaded by SIRUS' : 'Loaded by another app'
