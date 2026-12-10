// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/preact'
import { h } from 'preact'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SEED_MODELS } from '../mock/seed.js'
import { Composer } from './Composer.js'
import { ModePicker } from './ModePicker.js'

afterEach(cleanup)

describe('ModePicker', () => {
  it('shows the mode as a chip with its label', () => {
    render(h(ModePicker, { mode: 'smart', onChange: vi.fn() }))
    const chip = screen.getByRole('button', { name: 'Permissions: Ask for changes' })
    expect(chip.textContent).toContain('Ask for changes')
    expect(chip.getAttribute('aria-expanded')).toBe('false')
  })

  it('opens a menu of the five modes, each with its line, and marks the current one', () => {
    render(h(ModePicker, { mode: 'edits', onChange: vi.fn() }))
    fireEvent.click(screen.getByRole('button', { name: /Permissions/ }))
    const items = screen.getAllByRole('menuitemradio')
    expect(items.map((item) => item.querySelector('.opt-name')?.textContent)).toEqual([
      'Ask every time',
      'Ask for changes',
      'Auto-accept edits',
      'Plan only',
      "Don't ask",
    ])
    expect(items.map((item) => item.getAttribute('aria-checked'))).toEqual([
      'false',
      'false',
      'true',
      'false',
      'false',
    ])
    expect(
      screen.getByText(/except passwords, your keychain and outside the project folder/),
    ).toBeTruthy()
  })

  it('chooses a mode and closes', () => {
    const onChange = vi.fn()
    render(h(ModePicker, { mode: 'smart', onChange }))
    fireEvent.click(screen.getByRole('button', { name: /Permissions/ }))
    fireEvent.click(screen.getByRole('menuitemradio', { name: /Plan only/ }))
    expect(onChange).toHaveBeenCalledWith('plan')
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it("tints the chip for Don't ask", () => {
    const { container } = render(h(ModePicker, { mode: 'auto', onChange: vi.fn() }))
    expect(container.querySelector('.mode-picker')?.getAttribute('data-mode')).toBe('auto')
  })
})

describe('the composer and the mode', () => {
  const draw = (mode: 'smart' | 'auto' | 'ask' = 'smart') => {
    const onMode = vi.fn()
    render(
      h(Composer, {
        running: false,
        models: SEED_MODELS,
        defaultModel: 'qwen3:32b',
        defaultOrchestrator: false,
        mode,
        onMode,
        onSend: vi.fn().mockResolvedValue(true),
        onStop: vi.fn(),
      }),
    )
    return { onMode, box: screen.getByLabelText<HTMLTextAreaElement>('Message') }
  }

  it('puts the chip beside the model button', () => {
    draw()
    expect(screen.getByRole('button', { name: /Permissions: Ask for changes/ })).toBeTruthy()
    expect(screen.getByRole('button', { name: /Model:/ })).toBeTruthy()
  })

  it('Shift+Tab steps to the next mode instead of leaving the field', () => {
    const { onMode, box } = draw('smart')
    const kept = fireEvent.keyDown(box, { key: 'Tab', shiftKey: true })
    expect(kept).toBe(false)
    expect(onMode).toHaveBeenCalledWith('edits')
  })

  it('cycles auto to ask, and ask round to smart', () => {
    const first = draw('auto')
    fireEvent.keyDown(first.box, { key: 'Tab', shiftKey: true })
    expect(first.onMode).toHaveBeenCalledWith('ask')
    cleanup()
    const second = draw('ask')
    fireEvent.keyDown(second.box, { key: 'Tab', shiftKey: true })
    expect(second.onMode).toHaveBeenCalledWith('smart')
  })

  it('leaves a plain Tab alone', () => {
    const { onMode, box } = draw()
    fireEvent.keyDown(box, { key: 'Tab' })
    expect(onMode).not.toHaveBeenCalled()
  })

  it('shows no chip where there is no core to set a mode on', () => {
    render(
      h(Composer, {
        running: false,
        models: SEED_MODELS,
        defaultModel: undefined,
        defaultOrchestrator: false,
        onSend: vi.fn().mockResolvedValue(true),
        onStop: vi.fn(),
      }),
    )
    expect(screen.queryByRole('button', { name: /Permissions/ })).toBeNull()
  })
})
