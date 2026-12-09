import { useState } from 'preact/hooks'
import { isLongPrompt } from './turn-prompt.js'

/** The right-aligned prompt bubble. A long prompt clamps to six lines with a fade. */
export function PromptBubble({ text }: { readonly text: string }) {
  const [expanded, setExpanded] = useState(false)
  const long = isLongPrompt(text)
  const clamped = long && !expanded
  return (
    <div class="prompt-row">
      <div class="prompt-wrap">
        <h2 class={clamped ? 'prompt prompt-clamped' : 'prompt'}>
          <span class="sr-only">You said: </span>
          {text}
        </h2>
        {long && (
          <button
            type="button"
            class="prompt-more"
            aria-expanded={expanded}
            onClick={() => {
              setExpanded((value) => !value)
            }}
          >
            {expanded ? 'Show less' : 'Show more'}
          </button>
        )}
      </div>
    </div>
  )
}
