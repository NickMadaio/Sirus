import type { SkillInfo } from '@sirus/app-api'
import { useCallback, useEffect, useRef, useState } from 'preact/hooks'
import { useRefreshOnFocus } from './use-refresh-on-focus.js'
import type { SkillsApi } from './settings-sections/types.js'

/** One project that has skills of its own. */
export interface ProjectSkills {
  readonly id: string
  readonly name: string
  readonly skills: readonly SkillInfo[]
}

export interface LoadedSkills {
  /** Where the user's own skills live. */
  readonly globalDir: string
  /** The user's own skills (and the ones that could not load). */
  readonly skills: readonly SkillInfo[]
  /** The projects that have a `.sirus/skills` folder with something in it. */
  readonly projects: readonly ProjectSkills[]
}

/** How often the open Skills page asks again (the core caches its scan for about 2 s). */
export const SKILLS_POLL_MS = 3000

export type SkillsState =
  | { readonly status: 'loading' }
  | { readonly status: 'error' }
  | ({ readonly status: 'ready' } & LoadedSkills)

async function projectSkills(
  api: SkillsApi,
  project: SkillsApi['projects'][number],
): Promise<ProjectSkills> {
  const { skills } = await api.list(project.id).catch(() => ({ skills: [] as SkillInfo[] }))
  return { ...project, skills: skills.filter((skill) => skill.source === 'project') }
}

/** The global skills, then each project's own skills (only the projects that have some). */
export async function loadSkills(api: SkillsApi): Promise<LoadedSkills> {
  const [base, own] = await Promise.all([
    api.list(),
    Promise.all(api.projects.map((project) => projectSkills(api, project))),
  ])
  return {
    globalDir: base.globalDir,
    skills: base.skills,
    projects: own.filter((project) => project.skills.length > 0),
  }
}

/** The skills the settings page lists: loaded once, and again on `reload`. */
export function useSkillsSource(api: SkillsApi | undefined) {
  const [state, setState] = useState<SkillsState>({ status: 'loading' })
  const latest = useRef(0)
  const current = useRef(api)
  current.current = api
  const present = api !== undefined
  const reload = useCallback((): void => {
    const source = current.current
    if (source === undefined) return
    latest.current += 1
    const mine = latest.current
    loadSkills(source).then(
      (loaded) => {
        if (mine === latest.current) setState({ status: 'ready', ...loaded })
      },
      () => {
        if (mine === latest.current) setState({ status: 'error' })
      },
    )
  }, [present])
  useEffect(() => {
    setState({ status: 'loading' })
    reload()
  }, [reload])
  // A folder added or deleted in Finder shows up while the page is open or on coming back to it.
  useRefreshOnFocus(reload, present, SKILLS_POLL_MS)
  return { state, reload }
}
