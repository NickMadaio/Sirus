// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/preact'
import { h } from 'preact'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PlusMenu } from './plus-menu.js'

afterEach(cleanup)

function draw(overrides: Partial<Parameters<typeof PlusMenu>[0]> = {}) {
  const onSkill = vi.fn()
  const onOrchestrator = vi.fn()
  render(h(PlusMenu, { skill: 'auto', orchestrator: false, onSkill, onOrchestrator, ...overrides }))
  const trigger = screen.getByRole('button', { name: 'Mode and options' })
  return { onSkill, onOrchestrator, trigger }
}

const orchestratorRow = (): HTMLElement =>
  screen.getByRole('menuitemcheckbox', { name: /Orchestrator mode/ })

describe('PlusMenu', () => {
  it('is a menu button that reports its expanded state', () => {
    const { trigger } = draw()
    expect(trigger.getAttribute('aria-haspopup')).toBe('menu')
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(trigger)
    expect(trigger.getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByRole('menu')).toBeTruthy()
  })

  it('lists the modes as radios and the orchestrator as a checkbox', () => {
    const { trigger } = draw({ skill: 'research', orchestrator: true })
    fireEvent.click(trigger)
    const modes = screen.getAllByRole('menuitemradio')
    expect(modes.map((m) => m.getAttribute('aria-checked'))).toEqual([
      'false',
      'false',
      'true',
      'false',
      'false',
    ])
    expect(orchestratorRow().getAttribute('aria-checked')).toBe('true')
  })

  it('focuses the selected mode on open and moves with the arrows', () => {
    const { trigger } = draw({ skill: 'chat' })
    fireEvent.click(trigger)
    const items = [...screen.getAllByRole('menuitemradio'), orchestratorRow()]
    expect(document.activeElement).toBe(items[1])
    const menu = screen.getByRole('menu')
    fireEvent.keyDown(menu, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(items[2])
    fireEvent.keyDown(menu, { key: 'End' })
    expect(document.activeElement).toBe(items[5])
    fireEvent.keyDown(menu, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(items[5])
    fireEvent.keyDown(menu, { key: 'Home' })
    expect(document.activeElement).toBe(items[0])
  })

  it('Enter picks a mode, closes, and returns focus to the button', () => {
    const { trigger, onSkill } = draw()
    fireEvent.click(trigger)
    const menu = screen.getByRole('menu')
    fireEvent.keyDown(menu, { key: 'ArrowDown' })
    fireEvent.keyDown(menu, { key: 'Enter' })
    expect(onSkill).toHaveBeenCalledWith('chat')
    expect(screen.queryByRole('menu')).toBeNull()
    expect(document.activeElement).toBe(trigger)
  })

  it('toggling the orchestrator keeps the menu open', () => {
    const { trigger, onOrchestrator } = draw()
    fireEvent.click(trigger)
    fireEvent.click(orchestratorRow())
    expect(onOrchestrator).toHaveBeenCalledWith(true)
    expect(screen.getByRole('menu')).toBeTruthy()
  })

  it('Escape closes and returns focus; so does an outside click', () => {
    const { trigger } = draw()
    fireEvent.click(trigger)
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
    expect(screen.queryByRole('menu')).toBeNull()
    expect(document.activeElement).toBe(trigger)
    fireEvent.click(trigger)
    fireEvent.pointerDown(document.body)
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('clicking the button again closes it', () => {
    const { trigger } = draw()
    fireEvent.click(trigger)
    fireEvent.click(trigger)
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('opens above the field, clamped to the window', () => {
    const { trigger } = draw()
    fireEvent.click(trigger)
    const style = screen.getByRole('menu').getAttribute('style') ?? ''
    expect(style).toContain('max-height')
    expect(style).toContain('width')
  })

  it('closes when Tab moves focus outside, but not within the menu', () => {
    const { trigger } = draw()
    fireEvent.click(trigger)
    const [first, second] = screen.getAllByRole('menuitemradio')
    if (first === undefined || second === undefined) throw new Error('rows missing')
    fireEvent.focusOut(first, { relatedTarget: second })
    expect(screen.getByRole('menu')).toBeTruthy()
    fireEvent.focusOut(first, { relatedTarget: document.body })
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('closes when focus leaves to nothing', () => {
    const { trigger } = draw()
    fireEvent.click(trigger)
    fireEvent.focusOut(screen.getAllByRole('menuitemradio')[0] ?? document.body, {
      relatedTarget: null,
    })
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('keeps focus where it is on a mouse press, as WebKit would otherwise drop it', () => {
    const { trigger } = draw()
    const press = (el: Element): boolean =>
      el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))
    expect(press(trigger)).toBe(false)
    fireEvent.click(trigger)
    expect(press(screen.getByRole('menu'))).toBe(false)
  })

  it('still opens when refreshing the list throws', () => {
    const onOpen = vi.fn(() => {
      throw new Error('offline')
    })
    const { trigger } = draw({ onOpen })
    fireEvent.click(trigger)
    expect(onOpen).toHaveBeenCalled()
    expect(screen.getByRole('menu')).toBeTruthy()
  })

  it('labels the menu', () => {
    const { trigger } = draw()
    fireEvent.click(trigger)
    expect(screen.getByRole('menu', { name: 'Composer options' })).toBeTruthy()
  })
})

describe('PlusMenu skills', () => {
  const mine = [
    {
      name: 'commit-message',
      description: 'Write a commit message',
      source: 'global' as const,
      folder: '/x/commit-message',
      enabled: true,
      trusted: true,
    },
  ]

  it('has no Skills group without skills', () => {
    const { trigger } = draw({ onUserSkill: vi.fn() })
    fireEvent.click(trigger)
    expect(screen.queryByText('Skills')).toBeNull()
  })

  it('asks for a fresh list each time it opens', () => {
    const onOpen = vi.fn()
    const { trigger } = draw({ onOpen })
    fireEvent.click(trigger)
    fireEvent.click(trigger)
    fireEvent.click(trigger)
    expect(onOpen).toHaveBeenCalledTimes(2)
  })

  it('picks a skill, closes, and picking it again clears it', () => {
    const onUserSkill = vi.fn()
    const { trigger } = draw({ userSkills: mine, onUserSkill })
    fireEvent.click(trigger)
    expect(screen.getByText('Skills')).toBeTruthy()
    fireEvent.click(screen.getByRole('menuitemradio', { name: /commit-message/ }))
    expect(onUserSkill).toHaveBeenCalledWith('commit-message')
    expect(screen.queryByRole('menu')).toBeNull()
    cleanup()
    const again = vi.fn()
    const next = draw({ userSkills: mine, userSkill: 'commit-message', onUserSkill: again })
    fireEvent.click(next.trigger)
    const row = screen.getByRole('menuitemradio', { name: /commit-message/ })
    expect(row.getAttribute('aria-checked')).toBe('true')
    fireEvent.click(row)
    expect(again).toHaveBeenCalledWith(undefined)
  })
})
