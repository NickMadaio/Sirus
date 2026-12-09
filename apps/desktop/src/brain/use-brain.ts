import type { BrainClient, BrainNote, BrainNoteItem, BrainSummary } from '@sirus/app-api'
import { useCallback, useEffect, useState } from 'preact/hooks'
import { messageOf } from '../setup/use-async.js'

export const SEARCH_DELAY_MS = 200

export interface BrainState {
  readonly info: BrainSummary | null
  readonly notes: readonly BrainNoteItem[]
  readonly note: BrainNote | null
  readonly backlinks: readonly BrainNoteItem[]
  readonly query: string
  readonly problem: string | null
  readonly loading: boolean
  readonly setQuery: (query: string) => void
  readonly open: (path: string) => void
  readonly reload: () => void
}

/** The Brain view's state: the summary, the (searched) list, and the open note with backlinks. */
export function useBrain(client: BrainClient): BrainState {
  const [info, setInfo] = useState<BrainSummary | null>(null)
  const [notes, setNotes] = useState<readonly BrainNoteItem[]>([])
  const [note, setNote] = useState<BrainNote | null>(null)
  const [backlinks, setBacklinks] = useState<readonly BrainNoteItem[]>([])
  const [query, setQuery] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [tick, setTick] = useState(0)

  useEffect(() => {
    let current = true
    const timer = setTimeout(
      () => {
        const summary = client.info()
        const list = summary.then((next) =>
          next.available ? client.notes({ q: query }) : { notes: [] },
        )
        Promise.all([summary, list]).then(
          ([nextInfo, nextList]) => {
            if (!current) return
            setInfo(nextInfo)
            setNotes(nextList.notes)
            setProblem(null)
            setLoading(false)
          },
          (error: unknown) => {
            if (!current) return
            setProblem(messageOf(error))
            setLoading(false)
          },
        )
      },
      query === '' ? 0 : SEARCH_DELAY_MS,
    )
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [client, query, tick])

  const open = useCallback(
    (path: string): void => {
      Promise.all([client.note(path), client.backlinks(path)]).then(
        ([nextNote, nextBacklinks]) => {
          setNote(nextNote)
          setBacklinks(nextBacklinks.notes)
          setProblem(null)
        },
        (error: unknown) => {
          setProblem(messageOf(error))
        },
      )
    },
    [client],
  )

  const reload = useCallback(() => {
    setTick((value) => value + 1)
  }, [])

  return { info, notes, note, backlinks, query, problem, loading, setQuery, open, reload }
}
