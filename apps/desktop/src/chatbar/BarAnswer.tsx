import { AskCard } from '../approval/AskCard.js'
import { PlanStrip } from '../home/PlanStrip.js'
import { RouteChip } from '../home/RouteChip.js'
import { latestNotes } from '../state/selectors.js'
import type { Store } from '../state/store.js'
import type { TurnView } from '../state/turn-view.js'
import { homeUrl } from '../ui/bridge.js'
import { ErrorNote } from '../ui/ErrorNote.js'
import { Markdown } from '../ui/MarkdownView.js'
import { toolItems } from '../ui/progress.js'
import { isStreaming } from '../ui/streaming.js'
import { Thinking } from '../ui/Thinking.js'
import { ToolProgress } from '../ui/ToolProgress.js'
import { isWaiting } from './waiting.js'

interface Props {
  readonly turn: TurnView
  readonly store: Store
  readonly sessionId: string | null
  readonly onOpenInApp: (event: MouseEvent) => void
}

/** What SIRUS is doing and has said: plain prose above the field with a fading gold hairline. */
export function BarAnswer({ turn, store, sessionId, onOpenInApp }: Props) {
  return (
    <div class="bar-answer">
      <div class="bar-answer-scroll">
        <RouteChip view={turn} />
        <PlanStrip view={turn} />
        <ToolProgress items={toolItems(turn.timeline)} />
        {isWaiting(turn) && <Thinking />}
        <div class="bar-notes" aria-live="polite">
          {latestNotes(turn, 2).map((line, index, all) => (
            <p key={line} class={index === all.length - 1 ? 'note note-new' : 'note'}>
              {line}
            </p>
          ))}
        </div>
        {turn.pending !== null && (
          <AskCard ask={turn.pending} onAnswer={(body) => void store.answer(turn.turnId, body)} />
        )}
        {isStreaming(turn) && (
          <div class="bar-result answer-streaming" aria-busy="true">
            <Markdown source={turn.draft} />
          </div>
        )}
        {turn.answer !== null && (
          <div class="bar-result">
            <Markdown source={turn.answer} />
            <a class="link-btn" href={homeUrl(sessionId)} onClick={onOpenInApp}>
              Open in app
            </a>
          </div>
        )}
        {turn.error !== null && (
          <ErrorNote
            message={turn.error.message}
            code={turn.error.code}
            recoverable={turn.error.recoverable}
          />
        )}
      </div>
    </div>
  )
}
