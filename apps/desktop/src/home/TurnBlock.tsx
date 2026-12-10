import type { AnswerBody } from '@sirus/app-api'
import { AskCard } from '../approval/AskCard.js'
import type { ModeHint } from '../approval/ApprovalCard.js'
import { formatDuration, formatTokens } from '../state/selectors.js'
import { isRunning, type TurnView } from '../state/turn-view.js'
import { Markdown } from '../ui/MarkdownView.js'
import { safeHref } from '../ui/markdown-parse.js'
import { ErrorNote } from '../ui/ErrorNote.js'
import { Thinking } from '../ui/Thinking.js'
import { PromptBubble } from './turn-prompt-bubble.js'
import { RouteChip } from './RouteChip.js'
import { TurnWork } from './turn-work.js'
import { isStreaming } from '../ui/streaming.js'

function host(location: string): string {
  try {
    return new URL(location).hostname.replace(/^www\./, '')
  } catch {
    return location
  }
}

function Sources({ view }: { readonly view: TurnView }) {
  if (view.sources.length === 0) return null
  return (
    <ul class="sources" aria-label="Sources">
      {view.sources.map((source) => {
        const href = source.kind === 'web' ? safeHref(source.location) : null
        const body = (
          <>
            <b>{source.n}</b>
            <span>{source.title}</span>
            <small>{host(source.location)}</small>
          </>
        )
        return (
          <li key={source.n}>
            {href === null ? (
              <span class="source">{body}</span>
            ) : (
              <a class="source" href={href} target="_blank" rel="noopener noreferrer">
                {body}
              </a>
            )}
          </li>
        )
      })}
    </ul>
  )
}

function Notes({ title, lines }: { readonly title: string; readonly lines: readonly string[] }) {
  if (lines.length === 0) return null
  return (
    <div class="aside">
      <span class="caption">{title}</span>
      <ul>
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </div>
  )
}

function Footer({ view }: { readonly view: TurnView }) {
  const stats = view.stats
  if (stats === null) return null
  const tokens = formatTokens(stats.promptTokens + stats.evalTokens)
  return (
    <p class="stats">
      {String(stats.steps)} steps · {String(stats.toolCalls)} tool calls · {tokens} tokens ·{' '}
      {formatDuration(stats.durationMs)} · {view.model}
    </p>
  )
}

/** Before the first plan, tool, note or answer has arrived. */
function nothingYet(view: TurnView): boolean {
  return view.timeline.length === 0 && view.plan === null && view.answer === null
}

interface Props {
  readonly view: TurnView
  readonly onAnswer: (turnId: string, body: AnswerBody) => void
  /** Offers to switch the chat's mode from an approval card. */
  readonly modeHint?: ModeHint | undefined
}

/** One turn, drawn only from its view: prompt, plan, timeline, ask, answer, sources, stats. */
export function TurnBlock({ view, onAnswer, modeHint }: Props) {
  const running = isRunning(view) && view.pending === null
  return (
    <section class="turn" aria-label="Turn">
      <PromptBubble text={view.prompt} skill={view.userSkill} />
      <div class="reply">
        <p class="reply-head">
          <span class="reply-mark" aria-hidden="true">
            {'\u2726'}
          </span>
          <span class="reply-name">SIRUS</span>
        </p>
        <RouteChip view={view} />
        <TurnWork view={view} />
        {view.pending !== null && (
          <AskCard
            ask={view.pending}
            modeHint={modeHint}
            onAnswer={(body) => {
              onAnswer(view.turnId, body)
            }}
          />
        )}
        {running && !isStreaming(view) && (
          <Thinking label={nothingYet(view) ? 'Thinking' : 'Working'} />
        )}
        {view.error !== null && (
          <ErrorNote
            message={view.error.message}
            code={view.error.code}
            recoverable={view.error.recoverable}
          />
        )}
        {isStreaming(view) && (
          <div class="answer answer-streaming" aria-busy="true">
            <Markdown source={view.draft} />
          </div>
        )}
        {view.answer !== null && (
          <div class={`answer answer-${view.ending ?? 'answered'}`}>
            <Markdown source={view.answer} />
          </div>
        )}
        <Sources view={view} />
        <Notes title="Assumed" lines={view.assumptions} />
        <Notes title="Could not do" lines={view.couldNotDo} />
        <Footer view={view} />
      </div>
    </section>
  )
}
