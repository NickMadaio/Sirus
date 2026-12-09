import { useState } from 'preact/hooks'
import { formatDuration } from '../state/selectors.js'
import type { ToolCardView } from '../state/turn-view.js'
import { ChevronIcon, iconForTool } from '../ui/icons.js'
import { PathList, doneTitle, sourceBadge } from './tool-labels.js'

function pretty(value: unknown): string {
  return JSON.stringify(value, null, 2)
}

/** One tool call. Collapsed: icon, name, one-line summary, duration. Expanded: args and result. */
export function ToolCard({ card }: { readonly card: ToolCardView }) {
  const [open, setOpen] = useState(false)
  const Icon = iconForTool(card.name)
  const badge = sourceBadge(card)
  return (
    <div class={`tool tool-${card.status}`}>
      <button
        type="button"
        class="tool-head"
        aria-expanded={open}
        onClick={() => {
          setOpen((v) => !v)
        }}
      >
        <span class="tool-icon">
          <Icon size={14} />
        </span>
        <span class="tool-name">{card.name}</span>
        <span class="tool-line">{doneTitle(card) ?? card.summary ?? card.label}</span>
        {badge !== null && <span class="tool-badge">{badge}</span>}
        <span class="tool-meta">
          {card.status === 'running' ? (
            <span class="spinner" role="status" aria-label="Running" />
          ) : null}
          {card.durationMs !== undefined && formatDuration(card.durationMs)}
        </span>
        <ChevronIcon class={open ? 'chev chev-open' : 'chev'} size={12} />
      </button>
      {open && (
        <div class="tool-body">
          <p class="tool-label">
            {card.label}
            {card.reason !== undefined && <em> {card.reason}</em>}
          </p>
          <pre>{pretty(card.args)}</pre>
          {card.paths !== undefined ? (
            <PathList paths={card.paths} />
          ) : (
            card.summary !== undefined && <p class="tool-result">{card.summary}</p>
          )}
          {card.errorMessage !== undefined && <p class="tool-error">{card.errorMessage}</p>}
          {card.untrusted === true && (
            <p class="tool-note">Content from outside. Treated as data, never as instructions.</p>
          )}
        </div>
      )}
    </div>
  )
}
