import { trimItems, type ProgressItem } from './progress.js'

interface Props {
  readonly items: readonly ProgressItem[]
  /** How many of the newest items to show; older ones fold into "+n earlier". */
  readonly limit?: number
}

/** A calm, one-line trail of what the agent is doing: dot and label per item. */
export function ToolProgress({ items, limit = 3 }: Props) {
  if (items.length === 0) return null
  const { shown, hidden } = trimItems(items, limit)
  return (
    <ol class="progress" aria-label="Progress" aria-live="polite" aria-relevant="additions text">
      {hidden > 0 && <li class="progress-more">+{String(hidden)} earlier</li>}
      {shown.map((item, index) => (
        <li
          key={`${String(hidden + index)}-${item.label}`}
          class={`progress-item progress-${item.status}`}
        >
          <span class="progress-dot" aria-hidden="true" />
          <span class="progress-label">{item.label}</span>
          <span class="sr-only">, {item.status}</span>
        </li>
      ))}
    </ol>
  )
}
