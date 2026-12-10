import type { Skill } from '@sirus/app-api'
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import type { Store } from '../state/store.js'
import { latestTurn } from '../state/thread.js'
import { isRunning } from '../state/turn-view.js'
import { bridge } from '../ui/bridge.js'
import { ErrorNote } from '../ui/ErrorNote.js'
import { keyIntent } from '../ui/keys.js'
import { useOrchestratorSwitch } from '../home/use-orchestrator-switch.js'
import { fitTextarea } from './autogrow.js'
import { BarAnswer } from './BarAnswer.js'
import { BarField } from './BarField.js'
import { useBarMotion } from './use-bar-motion.js'

/** The textarea's real line height, from its computed style. */
function lineHeightOf(field: HTMLElement): number {
  const px = Number.parseFloat(getComputedStyle(field).lineHeight)
  return Number.isFinite(px) && px > 0 ? px : FALLBACK_LINE_HEIGHT
}

function hideShell(): void {
  bridge().hide?.()
}

/** Used only when the computed line height is not a number (`normal`). */
const FALLBACK_LINE_HEIGHT = 24
const MAX_LINES = 4

/**
 * The Spotlight-style panel: the answer as prose above, the field below it, a starlight rim
 * and a breathing bloom around the field.
 */
export function ChatBar({
  store,
  initialSession,
}: {
  readonly store: Store
  readonly initialSession?: string | null
}) {
  const [text, setText] = useState('')
  const [skill, setSkill] = useState<Skill>('auto')
  const [orchestrator, setOrchestrator] = useState<boolean | undefined>(undefined)
  const orchestratorSwitch = useOrchestratorSwitch(store)
  const sending = useRef(false)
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

  // The setting changed (Settings, or this menu once saved): follow it, drop the local override.
  useEffect(() => {
    setOrchestrator(undefined)
  }, [orchestratorSwitch.on])

  useLayoutEffect(() => {
    const field = input.current
    if (field === null) return
    field.style.height = 'auto'
    const fit = fitTextarea(field.scrollHeight, {
      lineHeight: lineHeightOf(field),
      maxLines: MAX_LINES,
    })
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
    if (value === '' || running || sending.current) return
    sending.current = true
    setText('')
    try {
      const id = sessionId ?? (await store.newSession())?.id
      const body = { text: value, skill, ...(orchestrator === undefined ? {} : { orchestrator }) }
      const ok = id !== undefined && (await store.send(id, body))
      // A failed send gives the words back, unless something new has been typed since.
      if (!ok) setText((now) => (now === '' ? value : now))
    } finally {
      sending.current = false
    }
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
      class={`bar-stack cbar-in-${String(openKey % 2)}${closing ? ' cbar-out' : ''}`}
      data-skill={skill}
      data-working={running ? '' : undefined}
      onAnimationEnd={(event) => {
        if (event.animationName === 'bar-out') onExitEnd()
      }}
    >
      {turn !== null && (
        <BarAnswer turn={turn} store={store} sessionId={sessionId} onOpenInApp={openInApp} />
      )}
      <div class="cbar card">
        <BarField
          text={text}
          skill={skill}
          orchestrator={orchestrator ?? orchestratorSwitch.on}
          orchestratorNote={orchestratorSwitch.note}
          running={running}
          inputRef={input}
          onText={setText}
          onSkill={setSkill}
          onOrchestrator={(on) => {
            setOrchestrator(on)
            orchestratorSwitch.save(on)
          }}
          onSubmit={() => void submit()}
          onStop={() => {
            if (turn !== null) void store.cancel(turn.turnId)
          }}
        />
        {store.error.value !== null && <ErrorNote message={store.error.value} />}
      </div>
      <div class="bar-bloom" aria-hidden="true" />
    </div>
  )
}
