// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/preact'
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

  it('counts the stars past the cap', () => {
    const crowd = Array.from({ length: 15 }, (_, i) => star(`p${String(i)}`, i))
    render(h(SkyMap, { stars: crowd, onOpen: vi.fn() }))
    expect(screen.getAllByRole('button')).toHaveLength(12)
    expect(screen.getByText('+3 more')).toBeTruthy()
  })

  it('asks for a first folder when there are no projects', () => {
    const onAddFolder = vi.fn()
    render(h(SkyMap, { stars: [], onOpen: vi.fn(), onAddFolder }))
    fireEvent.click(screen.getByRole('button', { name: /first project/ }))
    expect(onAddFolder).toHaveBeenCalled()
    expect(screen.getByText('Your first project')).toBeTruthy()
  })
})
