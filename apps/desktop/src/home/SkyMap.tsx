import { useMemo, useState } from 'preact/hooks'
import { Belt } from '../ui/icons-brand.js'
import {
  layoutSky,
  neighbour,
  SKY_HEIGHT,
  SKY_WIDTH,
  type SkyProject,
  type SkyStar,
  type StarState,
} from './sky-layout.js'

/** The four-point star on a 22 grid, centred on (11, 11), 18 across. */
const STAR_PATH =
  'M11 2C11.5 7.2 14.8 10.5 20 11C14.8 11.5 11.5 14.8 11 20C10.5 14.8 7.2 11.5 2 11C7.2 10.5 10.5 7.2 11 2Z'
const STAR_SPAN = 18

const STATE_LABEL: Readonly<Record<StarState, string>> = {
  idle: '',
  running: 'running',
  needs: 'needs you',
  error: 'failed',
}

interface Props {
  readonly stars: readonly SkyProject[]
  /** A star was chosen. `newChat` is set by Shift: start a fresh chat there instead. */
  readonly onOpen: (projectId: string, newChat: boolean) => void
  /** With no projects the map shows one dim star that asks for a folder. */
  readonly onAddFolder?: (() => void) | undefined
}

const pct = (value: number, of: number): string => `${String((value / of) * 100)}%`

function ariaLabel(star: SkyStar): string {
  const state = STATE_LABEL[star.state]
  return state === '' ? `Open ${star.name}` : `Open ${star.name}, ${state}`
}

function StarShape({ star, index, on }: { star: SkyStar; index: number; on: boolean }) {
  const live = star.state === 'running' || star.state === 'needs'
  return (
    <g
      class={`sky-star sky-${star.state}${live ? ' sky-live' : ''}${on ? ' sky-on' : ''}`}
      style={{ '--i': index }}
      transform={`translate(${String(star.x)} ${String(star.y)})`}
    >
      {star.state === 'needs' && <circle class="sky-ring" r="11" />}
      {star.state === 'running' && <circle class="sky-orbit-path" r="14" />}
      <g class="sky-spk">
        <path
          d={STAR_PATH}
          transform={`scale(${String(star.spike / STAR_SPAN)}) translate(-11 -11)`}
        />
      </g>
      {star.state === 'running' && (
        <g class="sky-orb">
          <circle cx="14" r="2.3" />
        </g>
      )}
      <circle class="sky-core" r={star.core} />
    </g>
  )
}

function Edges({
  layout,
  active,
}: {
  layout: ReturnType<typeof layoutSky>
  active: string | null
}) {
  const at = new Map(layout.stars.map((s) => [s.id, s] as const))
  return (
    <>
      {layout.edges.map(([a, b], i) => {
        const from = at.get(a)
        const to = at.get(b)
        if (from === undefined || to === undefined) return null
        const hot = active !== null && (a === active || b === active)
        return (
          <path
            key={`${a}-${b}`}
            class={hot ? 'sky-edge sky-edge-hot' : 'sky-edge'}
            style={{ '--d': i }}
            pathLength="1"
            d={`M${String(from.x)} ${String(from.y)}L${String(to.x)} ${String(to.y)}`}
          />
        )
      })}
    </>
  )
}

function FirstStar({ onAdd }: { onAdd: (() => void) | undefined }) {
  const body = (
    <>
      <svg class="sky-first-ring" viewBox="0 0 64 64" aria-hidden="true">
        <circle cx="32" cy="32" r="28" />
        <path d={STAR_PATH} transform="translate(21 21)" />
      </svg>
      <span class="sky-lab">Your first project</span>
    </>
  )
  return onAdd === undefined ? (
    <div class="sky-first">{body}</div>
  ) : (
    <button
      type="button"
      class="sky-first"
      aria-label="Add a folder: your first project"
      onClick={onAdd}
    >
      {body}
    </button>
  )
}

/** Arrow keys walk the stars left to right, and focus follows. */
function moveFocus(event: KeyboardEvent, stars: readonly SkyStar[], from: string): void {
  const step =
    event.key === 'ArrowRight' || event.key === 'ArrowDown'
      ? 1
      : event.key === 'ArrowLeft' || event.key === 'ArrowUp'
        ? -1
        : 0
  if (step === 0) return
  event.preventDefault()
  const to = neighbour(stars, from, step)
  const root = (event.currentTarget as HTMLElement).closest('.sky')
  const buttons = root?.querySelectorAll<HTMLElement>('[data-star]') ?? []
  for (const button of buttons) if (button.getAttribute('data-star') === to) button.focus()
}

interface ButtonsProps {
  readonly stars: readonly SkyStar[]
  readonly onOpen: (projectId: string, newChat: boolean) => void
  readonly onActive: (id: string | null) => void
}

/** One real button per star, in recency order, laid over its drawing. */
function StarButtons({ stars, onOpen, onActive }: ButtonsProps) {
  return (
    <ul class="sky-stars">
      {stars.map((star) => (
        <li key={star.id} style={{ left: pct(star.x, SKY_WIDTH), top: pct(star.y, SKY_HEIGHT) }}>
          <button
            type="button"
            class={`sky-btn sky-btn-${star.state}${star.labelLeft ? ' sky-left' : ''}`}
            data-star={star.id}
            aria-label={ariaLabel(star)}
            onClick={(event) => {
              onOpen(star.id, event.shiftKey)
            }}
            onKeyDown={(event) => {
              moveFocus(event, stars, star.id)
            }}
            onPointerEnter={() => {
              onActive(star.id)
            }}
            onPointerLeave={() => {
              onActive(null)
            }}
            onFocus={() => {
              onActive(star.id)
            }}
            onBlur={() => {
              onActive(null)
            }}
          >
            <span class="sky-text" aria-hidden="true">
              <span class="sky-lab">{star.name}</span>
              {star.state !== 'idle' && <span class="sky-st">{STATE_LABEL[star.state]}</span>}
            </span>
          </button>
        </li>
      ))}
    </ul>
  )
}

/** Projects as a constellation: each star a button, the newest brightest. */
export function SkyMap({ stars, onOpen, onAddFolder }: Props) {
  const layout = useMemo(() => layoutSky(stars), [stars])
  const [active, setActive] = useState<string | null>(null)
  if (layout.stars.length === 0) {
    return (
      <div class="sky-box">
        <div class="sky sky-empty">
          <FirstStar onAdd={onAddFolder} />
        </div>
      </div>
    )
  }
  return (
    <div class="sky-box">
      <div class="sky" role="group" aria-label="Project constellation">
        <svg
          viewBox={`0 0 ${String(SKY_WIDTH)} ${String(SKY_HEIGHT)}`}
          aria-hidden="true"
          focusable="false"
        >
          <Edges layout={layout} active={active} />
          {layout.stars.map((star, i) => (
            <StarShape key={star.id} star={star} index={i} on={active === star.id} />
          ))}
        </svg>
        <StarButtons stars={layout.stars} onOpen={onOpen} onActive={setActive} />
        {layout.more > 0 && (
          <p class="sky-more">
            <Belt size={16} />
            {`+${String(layout.more)} more`}
          </p>
        )}
      </div>
    </div>
  )
}
