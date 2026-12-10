import type { ProjectSummary, SessionSummary } from '@sirus/app-api'
import { useEffect, useMemo, useRef } from 'preact/hooks'
import { skyEyebrow, skyStatus } from './greeting.js'
import { skyCounts, skyProjects } from './sky-data.js'
import { SkyMap } from './SkyMap.js'
import { useParallax } from './use-parallax.js'

/** Things to start with: the Rise list. ⌘1 to ⌘3 run them. */
export const RISE: readonly string[] = [
  'Research a topic, sourced',
  'Read this repo and explain it',
  'Draft from my notes',
]

export interface HomeSky {
  readonly projects: readonly ProjectSummary[]
  readonly sessions: readonly SessionSummary[]
  readonly onOpenProject: (projectId: string, newChat: boolean) => void
  /** Without it the first-star prompt is only a label. */
  readonly onAddFolder?: (() => void) | undefined
}

interface Props {
  readonly sky: HomeSky
  readonly hour: number
  readonly now: Date
  readonly onSuggest: (text: string) => void
}

type RiseKey = Pick<KeyboardEvent, 'key' | 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'repeat'>

/** Which Rise row a plain ⌘ digit asks for, or -1. Held keys and other modifiers do not count. */
export function riseIndex(event: RiseKey): number {
  if (!event.metaKey || event.ctrlKey || event.altKey || event.shiftKey || event.repeat) return -1
  const at = Number.parseInt(event.key, 10) - 1
  return at >= 0 && at < RISE.length ? at : -1
}

/** The focus is somewhere words go: a field with text, a select, or rich text. */
function typing(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable || target instanceof HTMLSelectElement) return true
  return (
    (target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement) &&
    target.value !== ''
  )
}

function useRiseKeys(onSuggest: (text: string) => void): void {
  const latest = useRef(onSuggest)
  latest.current = onSuggest
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      const text = RISE[riseIndex(event)]
      if (text === undefined || typing(event.target)) return
      event.preventDefault()
      latest.current(text)
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
    }
  }, [])
}

/** The empty home: what the sky is doing, the constellation, and a few ways to begin. */
export function HomeHero({ sky, hour, now, onSuggest }: Props) {
  const root = useRef<HTMLDivElement>(null)
  useParallax(root)
  useRiseKeys(onSuggest)
  const stars = useMemo(() => skyProjects(sky.projects, sky.sessions), [sky.projects, sky.sessions])
  const counts = skyCounts(stars, sky.sessions)
  const status = skyStatus(hour, counts)
  return (
    <div class="home-hero" ref={root}>
      <p class="eyebrow hero-rise" style={{ '--d': 0 }}>
        {skyEyebrow(status.phase, now, counts.lit)}
      </p>
      <h2 class="hero-title hero-rise" style={{ '--d': 1 }}>
        {status.headline}
        <em class={status.waiting ? 'hero-sub hero-sub-gold' : 'hero-sub'}>{status.sub}</em>
      </h2>
      <div class="hero-rise" style={{ '--d': 2 }}>
        <SkyMap stars={stars} onOpen={sky.onOpenProject} onAddFolder={sky.onAddFolder} />
      </div>
      <p class="eyebrow hero-rise" style={{ '--d': 3 }}>
        Rise
      </p>
      <ul class="rise-list hero-rise" style={{ '--d': 4 }}>
        {RISE.map((text, i) => (
          <li key={text}>
            <button
              type="button"
              class="rise-row"
              onClick={() => {
                onSuggest(text)
              }}
            >
              <span class="rise-arrow" aria-hidden="true">
                ↗
              </span>
              {text}
              <kbd class="rise-key">{`⌘${String(i + 1)}`}</kbd>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
