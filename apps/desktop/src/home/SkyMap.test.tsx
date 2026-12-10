// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/preact'
import { h } from 'preact'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SkyMap } from './SkyMap.js'
import type { SkyProject } from './sky-layout.js'

afterEach(cleanup)

const star = (id: string, recency: number, state: SkyProject['state'] = 'idle'): SkyProject => ({
  id,
  name: id,
  recency,
  state,
})
const STARS = [star('sirus', 3, 'running'), star('web', 2, 'needs'), star('notes', 1)]

describe('SkyMap', () => {
  it('makes every project a labelled button', () => {
    render(h(SkyMap, { stars: STARS, onOpen: vi.fn() }))
    expect(screen.getByRole('button', { name: 'Open sirus, running' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Open web, needs you' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Open notes' })).toBeTruthy()
  })

  it('opens a project on click, and asks for a new chat on Shift', () => {
    const onOpen = vi.fn()
    render(h(SkyMap, { stars: STARS, onOpen }))
    fireEvent.click(screen.getByRole('button', { name: 'Open notes' }))
    expect(onOpen).toHaveBeenLastCalledWith('notes', false)
    fireEvent.click(screen.getByRole('button', { name: 'Open notes' }), { shiftKey: true })
    expect(onOpen).toHaveBeenLastCalledWith('notes', true)
  })

  it('lights the edges of a star on focus', () => {
    const { container } = render(h(SkyMap, { stars: STARS, onOpen: vi.fn() }))
    expect(container.querySelectorAll('.sky-edge-hot')).toHaveLength(0)
    fireEvent.focus(screen.getByRole('button', { name: 'Open web, needs you' }))
    expect(container.querySelectorAll('.sky-edge-hot').length).toBeGreaterThan(0)
    fireEvent.blur(screen.getByRole('button', { name: 'Open web, needs you' }))
    expect(container.querySelectorAll('.sky-edge-hot')).toHaveLength(0)
  })

  it('moves focus along the map with the arrow keys', () => {
    render(h(SkyMap, { stars: STARS, onOpen: vi.fn() }))
    const buttons = screen.getAllByRole('button')
    const first = [...buttons].sort(
      (a, b) =>
        parseFloat(a.parentElement?.style.left ?? '0') -
        parseFloat(b.parentElement?.style.left ?? '0'),
    )
    const [left, next] = first
    if (left === undefined) throw new Error('no stars')
    left.focus()
    fireEvent.keyDown(left, { key: 'ArrowRight' })
    expect(document.activeElement).toBe(next)
  })

  it('animates only the stars that are running or waiting', () => {
    const { container } = render(h(SkyMap, { stars: STARS, onOpen: vi.fn() }))
    expect(container.querySelectorAll('.sky-live')).toHaveLength(2)
  })

  it('reveals the projects past the cap so each can be opened', () => {
    const onOpen = vi.fn()
    const crowd = Array.from({ length: 15 }, (_, i) => star(`p${String(i)}`, i))
    render(h(SkyMap, { stars: crowd, onOpen }))
    expect(screen.getAllByRole('button', { name: /^Open p/ })).toHaveLength(12)
    const more = screen.getByRole('button', { name: '+3 more' })
    expect(more.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(more)
    expect(more.getAttribute('aria-expanded')).toBe('true')
    const rest = within(screen.getByRole('list', { name: 'More projects' })).getAllByRole('button')
    expect(rest).toHaveLength(3)
    const [firstRest] = rest
    if (firstRest === undefined) throw new Error('no rest')
    fireEvent.click(firstRest, { shiftKey: true })
    expect(onOpen).toHaveBeenCalledTimes(1)
    expect(onOpen.mock.calls[0]?.[1]).toBe(true)
    fireEvent.click(more)
    expect(screen.queryByRole('list', { name: 'More projects' })).toBeNull()
  })

  it('has one Tab stop, and the arrows and Home/End move it', () => {
    render(h(SkyMap, { stars: STARS, onOpen: vi.fn() }))
    const stars = screen.getAllByRole('button')
    expect(stars.filter((b) => b.tabIndex === 0)).toHaveLength(1)
    const byX = [...stars].sort(
      (a, b) =>
        parseFloat(a.parentElement?.style.left ?? '0') -
        parseFloat(b.parentElement?.style.left ?? '0'),
    )
    const last = byX[byX.length - 1]
    if (last === undefined || byX[0] === undefined) throw new Error('no stars')
    byX[0].focus()
    fireEvent.keyDown(byX[0], { key: 'End' })
    expect(document.activeElement).toBe(last)
    expect(stars.filter((b) => b.tabIndex === 0)).toEqual([last])
    fireEvent.keyDown(last, { key: 'Home' })
    expect(document.activeElement).toBe(byX[0])
  })

  it('asks for a first folder when there are no projects', () => {
    const onAddFolder = vi.fn()
    render(h(SkyMap, { stars: [], onOpen: vi.fn(), onAddFolder }))
    fireEvent.click(screen.getByRole('button', { name: /first project/ }))
    expect(onAddFolder).toHaveBeenCalled()
    expect(screen.getByText('Your first project')).toBeTruthy()
  })
})
