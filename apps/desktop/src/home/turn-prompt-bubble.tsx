import { useLayoutEffect, useRef, useState } from 'preact/hooks'
import { SparkleIcon } from '../ui/icons.js'
import { isLongPrompt } from './turn-prompt.js'

/** True when the clamped element hides text (the +1 forgives sub-pixel rounding). */
function overflows(el: HTMLElement): boolean {
  return el.scrollHeight > el.clientHeight + 1
}

/**
 * The right-aligned prompt bubble. It always clamps to six lines; the character heuristic only
 * guesses the first paint, then the real layout decides whether to show the fade and the button.
 */
export function PromptBubble({
  text,
  skill,
}: {
  readonly text: string
  /** The user skill this message was sent with. */
  readonly skill?: string | undefined
}) {
  const [expanded, setExpanded] = useState(false)
  const [hidden, setHidden] = useState(() => isLongPrompt(text))
  const heading = useRef<HTMLHeadingElement>(null)
  const open = useRef(expanded)
  open.current = expanded

  useLayoutEffect(() => {
    const el = heading.current
    if (el === null) return undefined
    const measure = (): void => {
      if (!open.current) setHidden(overflows(el))
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return undefined
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => {
      observer.disconnect()
    }
  }, [text, expanded])

  const classes = expanded
    ? 'prompt'
    : hidden
      ? 'prompt prompt-clamp prompt-clamped'
      : 'prompt prompt-clamp'
  return (
    <div class="prompt-row">
      <div class="prompt-wrap">
        {skill !== undefined && (
          <p class="prompt-skill" title={skill}>
            <SparkleIcon size={11} />
            <span>Skill: {skill}</span>
          </p>
        )}
        <h2 ref={heading} class={classes}>
          <span class="sr-only">You said: </span>
          {text}
        </h2>
        {(hidden || expanded) && (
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
