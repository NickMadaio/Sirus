import type { ProjectSummary, SessionSummary } from '@sirus/app-api'
import { describe, expect, it } from 'vitest'
import { skyCounts, skyProjects } from './sky-data.js'

const project = (id: string, kind: ProjectSummary['kind'] = 'folder'): ProjectSummary => ({
  id,
  name: id,
  sessionCount: 0,
  needsYou: 0,
  folder: `/f/${id}`,
  kind,
})
const session = (
  id: string,
  projectId: string,
  state: SessionSummary['state'],
  updatedAt = '2026-12-09T10:00:00.000Z',
): SessionSummary => ({ id, title: id, projectId, updatedAt, state })

describe('skyProjects', () => {
  it('maps what the project is doing to a star state', () => {
    const projects = [project('a'), project('b'), project('c'), project('d'), project('e')]
    const sessions = [
      session('1', 'a', 'working'),
      session('2', 'b', 'waiting_approval'),
      session('3', 'c', 'failed'),
      session('4', 'd', 'done'),
    ]
    const state = (id: string) => skyProjects(projects, sessions).find((p) => p.id === id)?.state
    expect(state('a')).toBe('running')
    expect(state('b')).toBe('needs')
    expect(state('c')).toBe('error')
    expect(state('d')).toBe('idle')
    expect(state('e')).toBe('idle')
  })

  it('lets a waiting chat outrank a running one, and takes the newest touch', () => {
    const sessions = [
      session('1', 'a', 'working', '2026-12-09T09:00:00.000Z'),
      session('2', 'a', 'waiting_input', '2026-12-09T11:00:00.000Z'),
    ]
    const [star] = skyProjects([project('a')], sessions)
    expect(star?.state).toBe('needs')
    expect(star?.recency).toBe(Date.parse('2026-12-09T11:00:00.000Z'))
  })

  it('skips the general project until it has chats', () => {
    const projects = [project('g', 'general'), project('a')]
    expect(skyProjects(projects, []).map((p) => p.id)).toEqual(['a'])
    expect(skyProjects(projects, [session('1', 'g', 'done')]).map((p) => p.id)).toEqual(['g', 'a'])
  })
})

describe('skyCounts', () => {
  it('counts lit stars and waiting chats', () => {
    const projects = [project('a'), project('b'), project('c')]
    const sessions = [
      session('1', 'a', 'working'),
      session('2', 'b', 'waiting_approval'),
      session('3', 'b', 'waiting_input'),
    ]
    expect(skyCounts(skyProjects(projects, sessions), sessions)).toEqual({
      projects: 3,
      lit: 2,
      waiting: 2,
    })
  })
})
