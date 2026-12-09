// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/preact'
import { h } from 'preact'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ConfirmPopover } from './confirm-popover.js'

afterEach(cleanup)

const show = (extra: Partial<Parameters<typeof ConfirmPopover>[0]> = {}) => {
  const onConfirm = vi.fn()
  const onCancel = vi.fn()
  render(
    h(ConfirmPopover, {
      title: 'Delete this chat?',
      body: "It moves to SIRUS's trash folder.",
      confirmLabel: 'Delete',
      danger: true,
      onConfirm,
      onCancel,
      ...extra,
    }),
  )
  return { onConfirm, onCancel }
}

describe('ConfirmPopover', () => {
  it('names itself and its description for a screen reader', () => {
    show()
    const dialog = screen.getByRole('alertdialog')
    expect(dialog.getAttribute('aria-labelledby')).toBeTruthy()
    expect(screen.getByText('Delete this chat?')).toBeTruthy()
    expect(screen.getByText("It moves to SIRUS's trash folder.")).toBeTruthy()
    expect(dialog.getAttribute('aria-describedby')).toBeTruthy()
  })

  it('puts focus on Cancel so Enter never deletes by accident', () => {
    show()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cancel' }))
  })

  it('confirms and cancels with the buttons, and marks the danger one', () => {
    const { onConfirm, onCancel } = show()
    const del = screen.getByRole('button', { name: 'Delete' })
    expect(del.className).toContain('pill-danger')
    fireEvent.click(del)
    expect(onConfirm).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onCancel).toHaveBeenCalledTimes(1)
  })

  it('cancels on Escape without letting it reach anything behind', () => {
    const { onCancel } = show()
    const behind = vi.fn()
    document.addEventListener('keydown', behind)
    fireEvent.keyDown(screen.getByRole('alertdialog'), { key: 'Escape' })
    document.removeEventListener('keydown', behind)
    expect(onCancel).toHaveBeenCalledTimes(1)
    expect(behind).not.toHaveBeenCalled()
  })

  it('cancels on a press outside, not inside', () => {
    const { onCancel } = show()
    fireEvent.pointerDown(screen.getByText('Delete this chat?'))
    expect(onCancel).not.toHaveBeenCalled()
    fireEvent.pointerDown(document.body)
    expect(onCancel).toHaveBeenCalledTimes(1)
  })

  it('uses the confirm label it is given', () => {
    show({ confirmLabel: 'Stop and delete' })
    expect(screen.getByRole('button', { name: 'Stop and delete' })).toBeTruthy()
  })
})
