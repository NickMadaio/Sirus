// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/preact'
import { h } from 'preact'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SEED_MODELS } from '../mock/seed.js'
import { Composer } from './Composer.js'

afterEach(cleanup)

function draw(overrides: Partial<Parameters<typeof Composer>[0]> = {}) {
  const onResume = vi.fn()
  const onSend = vi.fn().mockResolvedValue(true)
  render(
    h(Composer, {
      running: false,
      models: SEED_MODELS,
      defaultModel: 'qwen3:32b',
      defaultOrchestrator: false,
      onSend,
      onStop: vi.fn(),
      resume: { label: '“Fix the drag handler” · 2h', onResume },
      ...overrides,
    }),
  )
  return { onResume, onSend, box: screen.getByLabelText<HTMLTextAreaElement>('Message') }
}

describe('the resume ghost', () => {
  it('offers the latest chat on an empty field', () => {
    const { box } = draw()
    expect(screen.getByText(/resume “Fix the drag handler” · 2h/)).toBeTruthy()
    expect(box.getAttribute('aria-describedby')).toBe('resume-ghost')
  })

  it('resumes on Tab and keeps focus handling to itself', () => {
    const { box, onResume } = draw()
    const proceeded = fireEvent.keyDown(box, { key: 'Tab' })
    expect(onResume).toHaveBeenCalledTimes(1)
    expect(proceeded).toBe(false)
  })

  it('hides as soon as there is text, and Tab no longer resumes', () => {
    const { box, onResume } = draw()
    fireEvent.input(box, { target: { value: 'hi' } })
    expect(screen.queryByText(/resume/)).toBeNull()
    expect(box.getAttribute('aria-describedby')).toBeNull()
    fireEvent.keyDown(box, { key: 'Tab' })
    expect(onResume).not.toHaveBeenCalled()
  })

  it('leaves Tab to an input method mid-composition', () => {
    const { box, onResume } = draw()
    fireEvent.keyDown(box, { key: 'Tab', isComposing: true })
    fireEvent.keyDown(box, { key: 'Tab', keyCode: 229 })
    expect(onResume).not.toHaveBeenCalled()
  })

  it('comes back when the field is emptied again', () => {
    const { box } = draw()
    fireEvent.input(box, { target: { value: 'hi' } })
    fireEvent.input(box, { target: { value: '' } })
    expect(screen.getByText(/resume/)).toBeTruthy()
  })

  it('leaves Shift+Tab to the mode switch', () => {
    const onMode = vi.fn()
    const { box, onResume } = draw({ mode: 'ask', onMode })
    fireEvent.keyDown(box, { key: 'Tab', shiftKey: true })
    expect(onResume).not.toHaveBeenCalled()
    expect(onMode).toHaveBeenCalled()
  })

  it('is absent without a chat to resume, and while a turn runs', () => {
    cleanup()
    draw({ resume: undefined })
    expect(screen.queryByText(/resume/)).toBeNull()
    cleanup()
    draw({ running: true })
    expect(screen.queryByText(/resume/)).toBeNull()
  })
})
