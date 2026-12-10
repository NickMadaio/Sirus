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
import { pageInfo, visibleGroups, type PageId } from './settings-pages.js'
import { pageTint } from './settings-tints.js'
import { SectionFor } from './settings-sections/index.js'
import { SCREEN_REQUESTED_EVENT } from './screen-access-row.js'
import type {
  ModelsApi,
  PermissionsApi,
  ScreenApi,
  SkillsApi,
  WebApi,
} from './settings-sections/types.js'
import type { OrchestratorApi } from './settings-sections/orchestrator.js'
import type { SuggestedApi } from './settings-sections/suggested.js'
import { SettingsSaveBar } from './settings-savebar.js'
import { useEscape, useInertSiblings } from './settings-shell.js'

interface Props {
  readonly settings: Settings
  readonly models: readonly ModelSummary[]
  /** Resolves null when saved, else why not (shown by the Save button). */
  readonly onSave: (next: Settings) => Promise<string | null> | undefined
  /** Called once the page has finished closing. */
  readonly onClose: () => void
  /** The settings button, so the page can grow from it and give focus back. */
  readonly origin?: SettingsOrigin | null
  /** Open first-run setup again. */
  readonly onRunSetup?: () => void
  /** Show the Brain view. */
  readonly onOpenBrain?: () => void
  /** The user's skills, from the core. */
  readonly skillsApi?: SkillsApi
  /** The browser, search tools and keys, from the core. */
  readonly web?: WebApi
  /** The macOS permissions, from the core. */
  readonly permissionsApi?: PermissionsApi
  /** Whether the screen may be read, from the core. */
  readonly screenApi?: ScreenApi
  /** Memory and the loaded models, from the core. */
  readonly modelsApi?: ModelsApi
  /** The orchestrator's decision model, from the core. */
  readonly orchestratorApi?: OrchestratorApi
  /** The suggested models, from the core. */
  readonly suggestedApi?: SuggestedApi
}

/** Screen viewing went from off to on with this save. */
function screenTurnedOn(before: Settings, after: Settings): boolean {
  return before.screen?.enabled !== true && after.screen?.enabled === true
}

/** Raises the macOS prompt, then tells the status row to look again. Never throws. */
async function askForScreen(api: ScreenApi | undefined): Promise<void> {
  if (api?.request === undefined) return
  try {
    await api.request()
  } catch {
    // The status row says what is true; a failed ask leaves it as it was.
  }
  window.dispatchEvent(new Event(SCREEN_REQUESTED_EVENT))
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
  const eyebrow = eyebrowFor(inShell)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => root.current?.focus(), [])
  useInertSiblings(root)
  // Closing with unsaved edits asks first; what was going to happen after waits for the answer.
  const [asking, setAsking] = useState(false)
  const after = useRef<(() => void) | undefined>(undefined)
  const requestClose = (next?: () => void): void => {
    if (!dirty) {
      close(next)
      return
    }
    after.current = next
    setAsking(true)
  }
  const save = (): void => {
    setSaveError(null)
    const next = withRoots(draft, roots)
    const result = onSave(next)
    if (result === undefined) return
    setSaving(true)
    result.then(
      (message) => {
        setSaving(false)
        setSaveError(message)
        if (message === null && screenTurnedOn(settings, next)) void askForScreen(props.screenApi)
      },
      () => {
        setSaving(false)
        setSaveError('Could not save your settings.')
      },
    )
  }
  useEscape(() => {
    requestClose()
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
          requestClose()
        }}
      />
      <main class="s-main">
        <div class="s-content" key={page} style={{ '--page-rgb': pageTint(page) }}>
          <header class="s-head sp-rise" style={{ '--i': 1 }}>
            <p class="s-eyebrow">{eyebrow}</p>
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
                      requestClose(onRunSetup)
                    }
              }
              skillsApi={props.skillsApi}
              web={props.web}
              screenApi={props.screenApi}
              permissionsApi={props.permissionsApi}
              modelsApi={props.modelsApi}
              orchestratorApi={props.orchestratorApi}
              suggestedApi={props.suggestedApi}
              onOpenBrain={
                onOpenBrain === undefined
                  ? undefined
                  : () => {
                      requestClose(onOpenBrain)
                    }
              }
            />
          </div>
          <p class="s-footer sp-rise" style={{ '--i': 3 }}>
            <span>Changes apply when you press Save.</span>
            <span>Private by design. On-device at the core.</span>
          </p>
        </div>
        {dirty && (
          <SettingsSaveBar
            confirmingDiscard={asking}
            onReset={() => {
              setDraft(settings)
              setRoots(settings.workspaceRoots.join('\n'))
            }}
            error={saveError}
            saving={saving}
            onSave={save}
            onDiscardAndClose={() => {
              close(after.current)
            }}
            onKeepEditing={() => {
              setAsking(false)
            }}
          />
        )}
      </main>
    </div>
  )
}

/** The mono line above the page title: how many sections there are. */
function eyebrowFor(inShell: boolean): string {
  const count = visibleGroups(inShell).reduce((sum, group) => sum + group.pages.length, 0)
  return `SETTINGS · ${String(count).padStart(2, '0')} SECTIONS`
}
