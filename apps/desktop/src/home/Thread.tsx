import type { AnswerBody } from '@sirus/app-api'
import type { ComponentChildren } from 'preact'
import type { ModeHint } from '../approval/ApprovalCard.js'
import { useEffect, useRef } from 'preact/hooks'
import type { Thread as ThreadData } from '../state/thread.js'
import { HomeHero, type HomeSky } from './HomeHero.js'
import { TurnBlock } from './TurnBlock.js'

const EMPTY_SKY: HomeSky = { projects: [], sessions: [], onOpenProject: () => undefined }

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
  /** What the empty home shows: projects as stars. */
  readonly sky?: HomeSky
  /** Hour of day for the sky's name; injectable for tests. */
  readonly hour?: number
}

/** The reading column, or the sky when there is nothing to read yet. Follows new content only while you are near the bottom. */
export function Thread({
  sessionId,
  turns,
  onAnswer,
  onSuggest,
  modeHint,
  footer,
  sky,
  hour,
}: Props) {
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
      <div class={turns.length === 0 ? 'thread thread-home' : 'thread'}>
        {turns.length === 0 ? (
          <HomeHero
            sky={sky ?? EMPTY_SKY}
            hour={hour ?? new Date().getHours()}
            now={new Date()}
            onSuggest={onSuggest}
          />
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
