import { useEffect, useRef, useState } from 'preact/hooks'
import { AskCard } from '../approval/AskCard.js'
import { PlanStrip } from '../home/PlanStrip.js'
import { latestNotes } from '../state/selectors.js'
import type { Store } from '../state/store.js'
import { latestTurn } from '../state/thread.js'
import { isRunning } from '../state/turn-view.js'
import { bridge, homeUrl } from '../ui/bridge.js'
import { ArrowUpIcon, StopIcon } from '../ui/icons.js'
import { keyIntent } from '../ui/keys.js'
import { Markdown } from '../ui/MarkdownView.js'

/** The Spotlight-style panel: one input, live progress, an inline card, the result. */
export function ChatBar({
  store,
  initialSession,
}: {
  readonly store: Store
  readonly initialSession?: string | null
}) {
  const [text, setText] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const sessionId = store.selectedId.value
  const turn = latestTurn(sessionId === null ? undefined : store.threads.value.get(sessionId))
  const running = turn !== null && isRunning(turn)

  useEffect(() => {
    void store.refresh().then(() => {
      if (initialSession !== undefined && initialSession !== null)
        void store.openSession(initialSession)
    })
    input.current?.focus()
    return store.connect()
  }, [store, initialSession])

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (keyIntent(event) === 'hide') bridge().hide?.()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
    }
  }, [])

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
    <div class="cbar card">
      <div class="bar-input">
        <input
          ref={input}
          type="text"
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
          {turn.answer !== null && (
            <div class="bar-result">
              <Markdown source={turn.answer} />
              <a class="link-btn" href={homeUrl(sessionId)} onClick={openInApp}>
                Open in app
              </a>
            </div>
          )}
          {turn.error !== null && <p class="error-note">{turn.error.message}</p>}
        </div>
      )}
      {store.error.value !== null && <p class="error-note">{store.error.value}</p>}
    </div>
  )
}
