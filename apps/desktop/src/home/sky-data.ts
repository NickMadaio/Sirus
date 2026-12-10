import type { ProjectSummary, SessionSummary } from '@sirus/app-api'
import { needsYou, sessionRunning } from '../state/selectors.js'
import type { SkyCounts } from './greeting.js'
import type { SkyProject, StarState } from './sky-layout.js'

function stateOf(sessions: readonly SessionSummary[]): StarState {
  if (sessions.some((s) => needsYou(s.state))) return 'needs'
  if (sessions.some((s) => sessionRunning(s.state))) return 'running'
  const newest = [...sessions].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))[0]
  return newest?.state === 'failed' ? 'error' : 'idle'
}

/** Projects as stars. The always-there general project only shows once it has chats. */
export function skyProjects(
  projects: readonly ProjectSummary[],
  sessions: readonly SessionSummary[],
): readonly SkyProject[] {
  return projects.flatMap((project) => {
    const mine = sessions.filter((s) => s.projectId === project.id)
    if (project.kind === 'general' && mine.length === 0) return []
    const touched = mine.map((s) => Date.parse(s.updatedAt)).filter(Number.isFinite)
    return [
      {
        id: project.id,
        name: project.name,
        recency: touched.length === 0 ? 0 : Math.max(...touched),
        state: stateOf(mine),
      },
    ]
  })
}

/** The numbers the headline is made from. */
export function skyCounts(
  stars: readonly SkyProject[],
  sessions: readonly SessionSummary[],
): SkyCounts {
  return {
    projects: stars.length,
    lit: stars.filter((s) => s.state === 'running' || s.state === 'needs').length,
    waiting: sessions.filter((s) => needsYou(s.state)).length,
  }
}
