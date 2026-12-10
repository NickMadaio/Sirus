import type { MemoryModel, ModelSummary, SystemMemory } from '@sirus/app-api'
import { formatBytes } from '../state/selectors.js'

/** The memory bar: how much of the model budget each group holds, in whole percents. */
export interface MemoryBar {
  readonly sirusPct: number
  readonly otherPct: number
  readonly freePct: number
}

const clampPct = (value: number): number => Math.max(0, Math.min(100, value))

/**
 * Room left for models: the budget less what models hold, and never more than the free memory
 * less the margin a load must leave (the same two limits the loader checks).
 */
export function modelRoomBytes(memory: SystemMemory): number {
  const byBudget = memory.gpuBudgetBytes - memory.sirusBytes - memory.otherBytes
  const byFree = memory.availableBytes - memory.marginBytes
  return Math.max(0, Math.min(byBudget, byFree))
}

/**
 * Pure: shares of the model budget (not of all RAM) for SIRUS's models, other apps' models and
 * the room left. When models hold more than the budget, the scale grows to fit them, so both
 * owners stay visible; the three always sum to at most 100.
 */
export function memoryBar(memory: SystemMemory): MemoryBar {
  const held = memory.sirusBytes + memory.otherBytes
  const budget = Math.max(1, memory.gpuBudgetBytes, held + modelRoomBytes(memory))
  const sirusPct = clampPct(Math.round((memory.sirusBytes / budget) * 100))
  const otherPct = Math.min(
    clampPct(Math.round((memory.otherBytes / budget) * 100)),
    100 - sirusPct,
  )
  const freePct = Math.min(
    clampPct(Math.round((modelRoomBytes(memory) / budget) * 100)),
    100 - sirusPct - otherPct,
  )
  return { sirusPct, otherPct, freePct }
}

/** One plain line under the bar: room against the model budget, then what holds it. */
export function memorySummary(memory: SystemMemory): string {
  return (
    `Room for models: ${formatBytes(modelRoomBytes(memory))} of ${formatBytes(memory.gpuBudgetBytes)} · ` +
    `SIRUS ${formatBytes(memory.sirusBytes)} · other apps ${formatBytes(memory.otherBytes)} · ` +
    `${formatBytes(memory.totalBytes)} RAM`
  )
}

/** The headline over the memory bar: room for models against the model budget. */
export function memoryHeadline(memory: SystemMemory): string {
  return `${formatBytes(modelRoomBytes(memory))} free for models of ${formatBytes(memory.gpuBudgetBytes)}`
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

/**
 * Pure: loaded models with SIRUS's own and the one in use first, then the rest. The order
 * within each group is kept, so the list does not shuffle between refreshes.
 */
export function orderLoaded(
  models: readonly MemoryModel[],
  inUse?: string,
): readonly MemoryModel[] {
  const rank = (model: MemoryModel): number =>
    model.name === inUse ? 0 : model.owner === 'sirus' ? 1 : 2
  return models
    .map((model, index) => ({ model, index }))
    .sort((a, b) => rank(a.model) - rank(b.model) || a.index - b.index)
    .map(({ model }) => model)
}

/** The owner as words for the list ("SIRUS" or "another app"). */
export const ownerLabel = (owner: 'sirus' | 'other'): string =>
  owner === 'sirus' ? 'Loaded by SIRUS' : 'Loaded by another app'
