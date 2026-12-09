import type { ModelSummary, Settings } from '@sirus/app-api'
import { useEffect, useRef, useState } from 'preact/hooks'
import { bridge } from '../ui/bridge.js'
import { isDirty, withRoots } from './settings-edit.js'
import {
  clipFor,
  FADE_MS,
  FULL_CLIP,
  OPEN_MS,
  prefersReducedMotion,
  type SettingsOrigin,
} from './settings-motion.js'
import { SettingsNav } from './settings-nav.js'
import { pageInfo, type PageId } from './settings-pages.js'
import { SectionFor } from './settings-sections/index.js'

interface Props {
  readonly settings: Settings
  readonly models: readonly ModelSummary[]
  readonly onSave: (next: Settings) => void
  /** Called once the page has finished closing. */
  readonly onClose: () => void
  /** The settings button, so the page can grow from it and give focus back. */
  readonly origin?: SettingsOrigin | null
  /** Open first-run setup again. */
  readonly onRunSetup?: () => void
  /** Show the Brain view. */
  readonly onOpenBrain?: () => void
}

type Phase = 'enter' | 'open' | 'exit'

function useChatbarClaim(): string | null {
  const [owner, setOwner] = useState<string | null>(null)
  useEffect(() => {
    void bridge()
      .chatbarClaim?.()
      .then(setOwner, () => undefined)
  }, [])
  return owner
}

/** Drives enter, open and exit; closing runs the exit and then calls `done`. */
function usePhase(origin: SettingsOrigin | null, done: () => void) {
  const [phase, setPhase] = useState<Phase>('enter')
  const fade = origin === null || prefersReducedMotion()
  const timer = useRef<number | undefined>(undefined)
  useEffect(() => {
    // Two frames, so the starting clip is painted before the transition runs.
    const frame = requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        setPhase('open')
      })
    })
    return () => {
      cancelAnimationFrame(frame)
      window.clearTimeout(timer.current)
    }
  }, [])
  const close = (after?: () => void) => {
    if (timer.current !== undefined) return
    setPhase('exit')
    timer.current = window.setTimeout(
      () => {
        origin?.opener?.focus()
        done()
        after?.()
      },
      fade ? FADE_MS : OPEN_MS,
    )
  }
  return { phase, fade, close }
}

function clipStyle(phase: Phase, origin: SettingsOrigin | null, fade: boolean): string | undefined {
  if (fade || origin === null) return undefined
  return phase === 'open' ? FULL_CLIP : clipFor(origin.rect, window.innerWidth, window.innerHeight)
}

/** The full-window settings page. It grows from the gear button; Escape or Home closes it. */
export function SettingsPage(props: Props) {
  const { settings, models, onSave, onClose, onRunSetup, onOpenBrain } = props
  const origin = props.origin ?? null
  const [draft, setDraft] = useState(settings)
  const [roots, setRoots] = useState(settings.workspaceRoots.join('\n'))
  const [page, setPage] = useState<PageId>('shortcut')
  const root = useRef<HTMLDivElement>(null)
  const claimOwner = useChatbarClaim()
  const { phase, fade, close } = usePhase(origin, onClose)
  const inShell = bridge().core !== undefined
  const dirty = isDirty(settings, draft, roots)
  const info = pageInfo(page)

  useEffect(() => root.current?.focus(), [])
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close()
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
    }
  })

  const className = ['settings-page', fade ? 'is-fade' : '', phase === 'open' ? 'is-open' : '']
  const clip = clipStyle(phase, origin, fade)
  return (
    <div
      ref={root}
      class={className.filter((c) => c !== '').join(' ')}
      style={clip === undefined ? undefined : { clipPath: clip }}
      role="dialog"
      aria-modal="true"
      aria-label="Settings"
      tabIndex={-1}
    >
      <SettingsNav
        current={page}
        inShell={inShell}
        onSelect={setPage}
        onHome={() => {
          close()
        }}
      />
      <main class="s-main">
        <div class="s-content" key={page}>
          <header class="s-head sp-rise" style={{ '--i': 1 }}>
            <h1>{info.title}</h1>
            <p>{info.blurb}</p>
          </header>
          <div class="s-body sp-rise" style={{ '--i': 2 }}>
            <SectionFor
              page={page}
              draft={draft}
              onChange={setDraft}
              models={models}
              roots={roots}
              onRoots={setRoots}
              inShell={inShell}
              claimOwner={claimOwner}
              onRunSetup={
                onRunSetup === undefined
                  ? undefined
                  : () => {
                      close(onRunSetup)
                    }
              }
              onOpenBrain={
                onOpenBrain === undefined
                  ? undefined
                  : () => {
                      close(onOpenBrain)
                    }
              }
            />
          </div>
          <p class="s-footer sp-rise" style={{ '--i': 3 }}>
            Changes apply when you press Save.
          </p>
        </div>
        {dirty && (
          <div class="s-savebar" role="status">
            <span>Unsaved changes</span>
            <button
              type="button"
              class="pill pill-quiet"
              onClick={() => {
                setDraft(settings)
                setRoots(settings.workspaceRoots.join('\n'))
              }}
            >
              Discard
            </button>
            <button
              type="button"
              class="pill pill-accent"
              onClick={() => {
                onSave(withRoots(draft, roots))
              }}
            >
              Save
            </button>
          </div>
        )}
      </main>
    </div>
  )
}
