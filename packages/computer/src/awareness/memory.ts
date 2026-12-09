import type { AwarenessItem } from './types.js'

export const DEFAULT_MAX_ITEMS = 20
export const DEFAULT_MAX_TOKENS = 4000

export interface MemoryLimits {
  readonly maxItems: number
  readonly maxTokens: number
}

/** A rough estimate: four characters per token. */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4)
}

/** A short stable hash for spotting identical text. Not for security. */
export function hashText(text: string): string {
  let hash = 0x811c9dc5
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(16)
}

export function windowKeyOf(bundleId: string, windowTitle: string | undefined): string {
  return `${bundleId}::${windowTitle ?? ''}`
}

const totalTokens = (items: readonly AwarenessItem[]): number =>
  items.reduce((sum, item) => sum + item.tokens, 0)

/** The cheapest thing to lose: lowest score first, then oldest. Never the newest item. */
function evictionIndex(items: readonly AwarenessItem[]): number {
  let worst = -1
  for (let index = 0; index < items.length - 1; index += 1) {
    const item = items[index]
    const current = worst < 0 ? undefined : items[worst]
    if (item !== undefined && (current === undefined || item.score < current.score)) worst = index
  }
  return worst
}

/**
 * Add an item. A newer item from the same window replaces the old one; then the lowest-scored,
 * oldest items are dropped until the limits hold. Returns a new list.
 */
export function keepItem(
  items: readonly AwarenessItem[],
  item: AwarenessItem,
  limits: MemoryLimits,
): readonly AwarenessItem[] {
  if (item.tokens > limits.maxTokens) return items
  let next = [...items.filter((existing) => existing.windowKey !== item.windowKey), item]
  while (next.length > limits.maxItems || totalTokens(next) > limits.maxTokens) {
    const drop = evictionIndex(next)
    if (drop < 0) break
    next = next.filter((_, index) => index !== drop)
  }
  return next
}

export interface AwarenessMemory {
  items(): readonly AwarenessItem[]
  keep(item: AwarenessItem): readonly AwarenessItem[]
  hasText(textHash: string): boolean
  clear(): void
}

export function createAwarenessMemory(limits: Partial<MemoryLimits> = {}): AwarenessMemory {
  const resolved: MemoryLimits = {
    maxItems: limits.maxItems ?? DEFAULT_MAX_ITEMS,
    maxTokens: limits.maxTokens ?? DEFAULT_MAX_TOKENS,
  }
  let current: readonly AwarenessItem[] = []
  return {
    items: () => current,
    keep(item) {
      current = keepItem(current, item, resolved)
      return current
    },
    hasText: (textHash) => current.some((item) => item.textHash === textHash),
    clear() {
      current = []
    },
  }
}

/** The memory as short lines for a model prompt: best first. */
export function renderAwarenessContext(items: readonly AwarenessItem[]): string {
  return [...items]
    .sort((a, b) => b.score - a.score || b.capturedAt - a.capturedAt)
    .map((item) => {
      const where = [item.appName, item.windowTitle, item.url].filter(Boolean).join(' | ')
      return `- (${String(item.score)}) ${where}: ${item.text.replace(/\s+/g, ' ').slice(0, 200)}`
    })
    .join('\n')
}
