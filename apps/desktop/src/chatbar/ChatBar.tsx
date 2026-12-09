import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { AskCard } from '../approval/AskCard.js'
import { PlanStrip } from '../home/PlanStrip.js'
import { latestNotes } from '../state/selectors.js'
import type { Store } from '../state/store.js'
import { latestTurn } from '../state/thread.js'
import { isRunning, type TurnView } from '../state/turn-view.js'
import { bridge, homeUrl } from '../ui/bridge.js'
import { ArrowUpIcon, StopIcon } from '../ui/icons.js'
import { keyIntent } from '../ui/keys.js'
import { Markdown } from '../ui/MarkdownView.js'
import { ErrorNote } from '../ui/ErrorNote.js'
import { toolItems } from '../ui/progress.js'
import { Thinking } from '../ui/Thinking.js'
import { ToolProgress } from '../ui/ToolProgress.js'
import { useBarMotion } from './use-bar-motion.js'
import { isStreaming } from '../ui/streaming.js'

function hideShell(): void {
  bridge().hide?.()
}

/** Nothing has come back yet: no plan, no tool, no note, no answer. */
function isWaiting(turn: TurnView): boolean {
  return (
    isRunning(turn) &&
    turn.pending === null &&
    turn.plan === null &&
    turn.timeline.length === 0 &&
    turn.answer === null &&
    turn.draft === ''
  )
}

import { fitTextarea } from './autogrow.js'

/** Matches `.bar-input textarea` in styles/chatbar.css. */
const LINE_HEIGHT = 24
const MAX_LINES = 4

/** The Spotlight-style panel: one input, live progress, an inline card, the result. */
export function ChatBar({
  store,
  initialSession,
}: {
  readonly store: Store
  readonly initialSession?: string | null
}) {
  const [text, setText] = useState('')
  const input = useRef<HTMLTextAreaElement>(null)
  const sessionId = store.selectedId.value
  const turn = latestTurn(sessionId === null ? undefined : store.threads.value.get(sessionId))
  const running = turn !== null && isRunning(turn)
  const { closing, openKey, requestHide, onExitEnd } = useBarMotion(hideShell)

  useEffect(() => {
    void store.refresh().then(() => {
      if (initialSession !== undefined && initialSession !== null)
        void store.openSession(initialSession)
    })
    input.current?.focus()
    return store.connect()
  }, [store, initialSession])

  useLayoutEffect(() => {
    const field = input.current
    if (field === null) return
    field.style.height = 'auto'
    const fit = fitTextarea(field.scrollHeight, { lineHeight: LINE_HEIGHT, maxLines: MAX_LINES })
    field.style.height = `${fit.height}px`
    field.style.overflowY = fit.scrolls ? 'auto' : 'hidden'
  }, [text])

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (keyIntent(event) === 'hide') requestHide()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
    }
  }, [requestHide])

  const submit = async (): Promise<void> => {
    const value = text.trim()
    if (value === '' || running) return
    setText('')
    const id = sessionId ?? (await store.newSession())?.id
    if (id !== undefined) await store.send(id, { text: value, skill: 'auto' })
  }

  const openInApp = (event: MouseEvent): void => {
    const open = bridge().openHome
    if (open !== undefined) {
      event.preventDefault()
      open(sessionId ?? undefined)
    }
  }

  return (
    <div
      class={`cbar card cbar-in-${String(openKey % 2)}${closing ? ' cbar-out' : ''}`}
      onAnimationEnd={(event) => {
        if (event.animationName === 'bar-out') onExitEnd()
      }}
    >
      <div class="bar-input">
        <textarea
          ref={input}
          rows={1}
          value={text}
          placeholder="Ask SIRUS anything"
          aria-label="Ask SIRUS"
          onInput={(event) => {
            setText(event.currentTarget.value)
          }}
          onKeyDown={(event) => {
            if (keyIntent(event) === 'send') {
              event.preventDefault()
              void submit()
            }
          }}
        />
        {running ? (
          <button
            type="button"
            class="round round-stop"
            aria-label="Stop"
            onClick={() => void store.cancel(turn.turnId)}
          >
            <StopIcon size={13} />
          </button>
        ) : (
          <button
            type="button"
            class="round"
            aria-label="Send"
            disabled={text.trim() === ''}
            onClick={() => void submit()}
          >
            <ArrowUpIcon size={14} />
          </button>
        )}
      </div>
      {turn !== null && (
        <div class="bar-body">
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
              <a class="link-btn" href={homeUrl(sessionId)} onClick={openInApp}>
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
      )}
      {store.error.value !== null && <ErrorNote message={store.error.value} />}
    </div>
  )
}
