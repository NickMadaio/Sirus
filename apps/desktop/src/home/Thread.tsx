import type { AnswerBody } from '@sirus/app-api'
import type { ComponentChildren } from 'preact'
import type { ModeHint } from '../approval/ApprovalCard.js'
import { useEffect, useRef } from 'preact/hooks'
import type { Thread as ThreadData } from '../state/thread.js'
import { greetingFor } from './greeting.js'
import { TurnBlock } from './TurnBlock.js'

export const SUGGESTIONS: readonly string[] = [
  'Compare local embedding models for my notes',
  'Fix the flaky retry test',
]

interface Props {
  /** Switching between two chats plays a soft fade; no remount, so the composer is untouched. */
  readonly sessionId: string | null
  readonly turns: ThreadData
  readonly onAnswer: (turnId: string, body: AnswerBody) => void
  readonly onSuggest: (text: string) => void
  /** Offers to switch the chat's mode from an approval card. */
  readonly modeHint?: ModeHint | undefined
  /** Drawn after the last turn (the plan's Start button). */
  readonly footer?: ComponentChildren
  /** Hour of day for the greeting; injectable for tests. */
  readonly hour?: number
}

function Empty({
  onSuggest,
  hour,
}: {
  readonly onSuggest: (text: string) => void
  readonly hour: number
}) {
  return (
    <div class="empty">
      <div class="star-big" aria-hidden="true" />
      <h1>{greetingFor(hour)}</h1>
      <p>What should we work on?</p>
      <div class="suggest">
        {SUGGESTIONS.map((text) => (
          <button
            key={text}
            type="button"
            class="pill pill-quiet"
            onClick={() => {
              onSuggest(text)
            }}
          >
            {text}
          </button>
        ))}
      </div>
    </div>
  )
}

/** The centred reading column. Follows new content only while you are near the bottom. */
export function Thread({ sessionId, turns, onAnswer, onSuggest, modeHint, footer, hour }: Props) {
  const scroller = useRef<HTMLDivElement>(null)
  const stick = useRef(true)
  const last = useRef(sessionId)
  const phase = useRef(0)
  if (last.current !== sessionId) {
    if (last.current !== null && sessionId !== null) phase.current += 1
    last.current = sessionId
  }

  useEffect(() => {
    const element = scroller.current
    if (element !== null && stick.current) element.scrollTop = element.scrollHeight
  }, [turns])

  return (
    <div
      class={`thread-scroll thread-in-${String(phase.current % 2)}`}
      ref={scroller}
      onScroll={(event) => {
        const el = event.currentTarget
        stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80
      }}
    >
      <div class="thread">
        {turns.length === 0 ? (
          <Empty onSuggest={onSuggest} hour={hour ?? new Date().getHours()} />
        ) : (
          turns.map((view) => (
            <TurnBlock key={view.turnId} view={view} onAnswer={onAnswer} modeHint={modeHint} />
          ))
        )}
        {footer}
      </div>
    </div>
  )
}
