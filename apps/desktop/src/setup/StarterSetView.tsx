import type { StarterSet } from '@sirus/app-api'
import { useState } from 'preact/hooks'

/** The example starter set: names, sizes and a command to copy. Nothing is downloaded here. */
export function StarterSetView({ set }: { readonly set: StarterSet }) {
  const [copied, setCopied] = useState<string | null>(null)
  const copy = (command: string): void => {
    // A clipboard that is missing or refuses is fine: the command stays visible to copy by hand.
    try {
      void Promise.resolve(globalThis.navigator.clipboard.writeText(command)).catch(() => undefined)
    } catch {
      // No clipboard in this window.
    }
    setCopied(command)
  }
  return (
    <section class="setup-ask" aria-label="Example starter models">
      <h3 class="setup-h">Example starter set for {String(set.memoryGb)} GB of memory</h3>
      <p class="setup-note">{set.label}</p>
      <ul class="setup-list">
        {set.models.map((model) => (
          <li key={model.name} class="setup-row">
            <span class="setup-row-main">
              <strong>
                {model.name} <small>about {String(model.approxGb)} GB</small>
              </strong>
              <small>{model.note}</small>
              <code>{model.pullCommand}</code>
            </span>
            <button
              type="button"
              class="pill pill-quiet"
              onClick={() => {
                copy(model.pullCommand)
              }}
            >
              {copied === model.pullCommand ? 'Copied' : 'Copy command'}
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}
