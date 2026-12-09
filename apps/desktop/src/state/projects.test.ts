import { AppApiError, type ProjectSummary, type SessionSummary } from '@sirus/app-api'
import { describe, expect, it } from 'vitest'
import {
  dropProject,
  orderProjects,
  projectErrorMessage,
  rehomeSessions,
  upsertProject,
} from './projects.js'

const p = (id: string, kind: ProjectSummary['kind'] = 'folder', name = id): ProjectSummary => ({
  id,
  name,
  sessionCount: 0,
  needsYou: 0,
  folder: `/x/${id}`,
  kind,
})
const s = (id: string, projectId: string): SessionSummary => ({
  id,
  title: id,
  projectId,
  state: 'idle',
  updatedAt: '2026-12-09T10:00:00.000Z',
})

describe('project list helpers', () => {
  it('replaces a known project in place and appends a new one', () => {
    const list = [p('a'), p('b')]
    const renamed = upsertProject(list, p('a', 'folder', 'Renamed'))
    expect(renamed.map((x) => x.name)).toEqual(['Renamed', 'b'])
    expect(upsertProject(renamed, p('c')).map((x) => x.id)).toEqual(['a', 'b', 'c'])
    expect(upsertProject(list, p('b'))).toHaveLength(2)
    expect(list.map((x) => x.name)).toEqual(['a', 'b'])
  })

  it('drops a project without touching the others', () => {
    expect(dropProject([p('a'), p('b')], 'a').map((x) => x.id)).toEqual(['b'])
  })

  it('moves the chats of a removed project to general', () => {
    const before = [s('1', 'a'), s('2', 'b')]
    const after = rehomeSessions(before, 'a')
    expect(after.map((x) => x.projectId)).toEqual(['general', 'b'])
    expect(after[1]).toBe(before[1])
    expect(before[0]?.projectId).toBe('a')
  })

  it('pins general first and keeps the rest in order', () => {
    const ordered = orderProjects([p('a'), p('b'), p('general', 'general'), p('c')])
    expect(ordered.map((x) => x.id)).toEqual(['general', 'a', 'b', 'c'])
  })
})

describe('projectErrorMessage', () => {
  it('shows the core message for a validation error', () => {
    expect(projectErrorMessage(new AppApiError('validation', 'Name is taken.', 422))).toBe(
      'Name is taken.',
    )
  })

  it('maps a running chat, a missing project and the rest to plain words', () => {
    expect(projectErrorMessage(new AppApiError('conflict', 'x', 409))).toBe(
      'A chat in this project is still running.',
    )
    expect(projectErrorMessage(new AppApiError('not_found', 'x', 404))).toBe(
      'That project is no longer there.',
    )
    expect(projectErrorMessage(new AppApiError('validation', ' ', 422))).toBe(
      'Something went wrong. Try again.',
    )
    expect(projectErrorMessage(new AppApiError('boom', 'x', 500))).toBe(
      'Something went wrong. Try again.',
    )
    expect(projectErrorMessage(new TypeError('fetch failed'))).toBe(
      'Could not reach SIRUS. Try again.',
    )
  })
})
