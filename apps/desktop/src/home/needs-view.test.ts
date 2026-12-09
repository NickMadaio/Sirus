// @vitest-environment happy-dom
import type { ProjectSummary, SessionSummary } from '@sirus/app-api'
import { cleanup, fireEvent, render, screen } from '@testing-library/preact'
import { h } from 'preact'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { NeedsView, waitingFor } from './NeedsView.js'

afterEach(cleanup)

const NOW = Date.parse('2026-12-09T12:00:00.000Z')
const sessions: SessionSummary[] = [
  {
    id: 'a',
    title: 'Alpha',
    projectId: 'p1',
    updatedAt: '2026-12-09T11:00:00.000Z',
    state: 'waiting_approval',
    lastNote: 'Wants to run a command',
  },
  {
    id: 'b',
    title: 'Beta',
    projectId: 'p1',
    updatedAt: '2026-12-09T11:50:00.000Z',
    state: 'waiting_input',
  },
]
const projects: ProjectSummary[] = [{ id: 'p1', name: 'One', sessionCount: 2, needsYou: 2 }]

describe('NeedsView', () => {
  it('lists each waiting chat with project, reason and age, and opens on click', () => {
    const onOpen = vi.fn()
    render(h(NeedsView, { sessions, projects, now: NOW, onOpen }))
    expect(screen.getByText('Needs your approval')).toBeTruthy()
    expect(screen.getByText('Has a question for you')).toBeTruthy()
    expect(screen.getAllByText('One')).toHaveLength(2)
    expect(screen.getByText('1 h')).toBeTruthy()
    fireEvent.click(screen.getByText('Beta'))
    expect(onOpen).toHaveBeenCalledWith('b')
  })

  it('says so when nothing is waiting', () => {
    render(h(NeedsView, { sessions: [], projects, now: NOW, onOpen: vi.fn() }))
    expect(screen.getByText('Nothing is waiting on you.')).toBeTruthy()
  })

  it('words the reason by state', () => {
    expect(waitingFor('waiting_approval')).toBe('Needs your approval')
    expect(waitingFor('waiting_input')).toBe('Has a question for you')
  })
})
