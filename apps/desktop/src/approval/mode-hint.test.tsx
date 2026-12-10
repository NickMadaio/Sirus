// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/preact'
import { ApprovalRequestSchema, type PermissionMode } from '@sirus/contracts'
import { h } from 'preact'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { APPROVAL } from '../testing/events.js'
import { ApprovalCard } from './ApprovalCard.js'

afterEach(cleanup)

const draw = (runsIn: readonly PermissionMode[] | undefined, current: PermissionMode = 'smart') => {
  const onSwitch = vi.fn()
  const request = ApprovalRequestSchema.parse({
    ...APPROVAL,
    ...(runsIn === undefined ? {} : { runsIn }),
  })
  render(h(ApprovalCard, { request, onAnswer: vi.fn(), modeHint: { current, onSwitch } }))
  return onSwitch
}

describe('the "tired of asks" line on an approval card', () => {
  it('offers the modes that would have run the call', () => {
    draw(['edits', 'auto'])
    expect(screen.getByText(/Tired of asks like this\?/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Auto-accept edits' })).toBeTruthy()
    expect(screen.getByRole('button', { name: "Don't ask" })).toBeTruthy()
  })

  it("offers only Don't ask for a call that edits would still ask about", () => {
    draw(['auto'])
    expect(screen.queryByRole('button', { name: 'Auto-accept edits' })).toBeNull()
    expect(screen.getByRole('button', { name: "Don't ask" })).toBeTruthy()
  })

  it('switches the chat to the chosen mode', () => {
    const onSwitch = draw(['edits', 'auto'])
    fireEvent.click(screen.getByRole('button', { name: 'Auto-accept edits' }))
    expect(onSwitch).toHaveBeenCalledWith('edits')
  })

  it('is left out when no mode would have run the call', () => {
    draw(undefined)
    expect(screen.queryByText(/Tired of asks/)).toBeNull()
    cleanup()
    draw([])
    expect(screen.queryByText(/Tired of asks/)).toBeNull()
  })

  it('does not offer the mode the chat is already in', () => {
    draw(['edits', 'auto'], 'edits')
    expect(screen.queryByRole('button', { name: 'Auto-accept edits' })).toBeNull()
    expect(screen.getByRole('button', { name: "Don't ask" })).toBeTruthy()
  })
})
