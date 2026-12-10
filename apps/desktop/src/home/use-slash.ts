import type { SkillInfo } from '@sirus/app-api'
import { useEffect, useState } from 'preact/hooks'
import { matchSkills, slashQuery, stepActive } from './skill-rules.js'

export interface Slash {
  /** The suggestion list is showing. */
  readonly open: boolean
  readonly matches: readonly SkillInfo[]
  /** Index of the highlighted row. */
  readonly active: number
  readonly dismiss: () => void
  /** Handles a key while the list shows; true when it did, so the key must not do anything else. */
  readonly onKey: (event: KeyboardEvent, pick: (name: string) => void) => boolean
  /** Moves the highlight to a row (the pointer is over it). */
  readonly setActive: (index: number) => void
}

/**
 * Typing `/` at the start of the message suggests the skills that are on, filtered by what was
 * typed. Up and Down move, Enter or Tab pick, Escape closes. Enter on a name typed in full is left
 * alone so it sends, because a plain `/name` works too.
 */
export function useSlash(text: string, skills: readonly SkillInfo[]): Slash {
  const [index, setIndex] = useState(0)
  const [dismissedFor, setDismissedFor] = useState<string | null>(null)
  const query = slashQuery(text)
  const matches = query === null ? [] : matchSkills(skills, query)
  const open = matches.length > 0 && dismissedFor !== text
  const active = Math.min(index, Math.max(matches.length - 1, 0))

  useEffect(() => {
    setIndex(0)
  }, [query])

  const onKey: Slash['onKey'] = (event, pick) => {
    if (!open || event.isComposing) return false
    const chosen = matches[active]
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      setIndex(stepActive(event.key, active, matches.length))
      return true
    }
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      setDismissedFor(text)
      return true
    }
    const picks = event.key === 'Tab' ? !event.shiftKey : event.key === 'Enter' && !event.shiftKey
    if (!picks || chosen === undefined) return false
    if (event.key === 'Enter' && text === `/${chosen.name}`) return false
    event.preventDefault()
    pick(chosen.name)
    return true
  }

  return {
    open,
    matches,
    active,
    onKey,
    dismiss: () => {
      setDismissedFor(text)
    },
    setActive: setIndex,
  }
}
