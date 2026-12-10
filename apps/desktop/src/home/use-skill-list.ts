import type { SkillInfo, SkillsResponse } from '@sirus/app-api'
import { useCallback, useEffect, useRef, useState } from 'preact/hooks'

export type LoadSkills = (projectId?: string) => Promise<SkillsResponse>

/**
 * The skills for a chat's project. Loaded when the project changes and again on `refresh` (the
 * menu opening). The last list stays while a refresh runs, and when one fails; a reply that
 * arrives late for an earlier project is dropped.
 */
export function useSkillList(load: LoadSkills | undefined, projectId: string | undefined) {
  const [skills, setSkills] = useState<readonly SkillInfo[]>([])
  const latest = useRef(0)
  // The loader may be a new function on every render; only the project and the menu matter.
  const loader = useRef(load)
  loader.current = load
  const refresh = useCallback((): void => {
    const run = loader.current
    if (run === undefined) return
    latest.current += 1
    const mine = latest.current
    run(projectId).then(
      (next) => {
        if (mine === latest.current) setSkills(next.skills)
      },
      () => undefined,
    )
  }, [projectId])
  useEffect(() => {
    setSkills([])
    refresh()
  }, [refresh])
  return { skills, refresh }
}
