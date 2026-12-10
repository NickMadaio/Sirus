// @vitest-environment happy-dom
import type { ProjectSummary, SessionSummary } from '@sirus/app-api'
import { cleanup, fireEvent, render, screen } from '@testing-library/preact'
import { h } from 'preact'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { HomeHero, RISE, riseIndex } from './HomeHero.js'

afterEach(cleanup)

const project = (id: string): ProjectSummary => ({
  id,
  name: id,
  sessionCount: 1,
  needsYou: 0,
  folder: `/f/${id}`,
  kind: 'folder',
})
const session = (
  id: string,
  projectId: string,
  state: SessionSummary['state'],
): SessionSummary => ({
  id,
  title: id,
  projectId,
  updatedAt: '2026-12-10T10:00:00.000Z',
  state,
})

const NOW = new Date(2026, 11, 10, 19, 0)

function draw(onSuggest = vi.fn()) {
  render(
    h(HomeHero, {
      sky: {
        projects: [project('a'), project('b')],
        sessions: [session('1', 'a', 'working'), session('2', 'b', 'waiting_approval')],
        onOpenProject: vi.fn(),
      },
      hour: 19,
      now: NOW,
      onSuggest,
    }),
  )
  return onSuggest
}

describe('HomeHero', () => {
  it('states the sky: eyebrow, headline and who is waiting', () => {
    draw()
    expect(screen.getByText('Evening sky · Thu 10 Dec · 2 active')).toBeTruthy()
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe(
      'Two stars are lit.1 is waiting on you.',
    )
  })

  it('draws the constellation and the Rise list', () => {
    draw()
    expect(screen.getByRole('group', { name: 'Project constellation' })).toBeTruthy()
    for (const text of RISE) expect(screen.getByText(text)).toBeTruthy()
  })

  it('sends a Rise row on click and on the cmd digit', () => {
    const onSuggest = draw()
    fireEvent.click(screen.getByText(RISE[1] ?? ''))
    expect(onSuggest).toHaveBeenLastCalledWith(RISE[1])
    fireEvent.keyDown(window, { key: '3', metaKey: true })
    expect(onSuggest).toHaveBeenLastCalledWith(RISE[2])
  })

  it('leaves the digit alone while words are being typed', () => {
    const onSuggest = draw()
    const box = document.createElement('textarea')
    box.value = 'hello'
    document.body.append(box)
    fireEvent.keyDown(box, { key: '1', metaKey: true })
    expect(onSuggest).not.toHaveBeenCalled()
    box.remove()
  })
})

describe('riseIndex', () => {
  const key = (k: string, extra = {}) => ({
    key: k,
    metaKey: true,
    ctrlKey: false,
    altKey: false,
    ...extra,
  })
  it('maps cmd or ctrl plus 1-3 to a row', () => {
    expect(riseIndex(key('1'))).toBe(0)
    expect(riseIndex(key('3'))).toBe(2)
    expect(riseIndex(key('1', { metaKey: false, ctrlKey: true }))).toBe(0)
  })
  it('ignores other keys', () => {
    expect(riseIndex(key('4'))).toBe(-1)
    expect(riseIndex(key('a'))).toBe(-1)
    expect(riseIndex(key('1', { metaKey: false }))).toBe(-1)
    expect(riseIndex(key('1', { altKey: true }))).toBe(-1)
  })
})
