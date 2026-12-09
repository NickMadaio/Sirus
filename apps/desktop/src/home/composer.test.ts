// @vitest-environment happy-dom
/* eslint-disable @typescript-eslint/no-unnecessary-type-assertion -- tests poke at partial doubles */
import { StartTurnBodySchema, type ModelSummary } from '@sirus/app-api'
import { cleanup, fireEvent, render, screen } from '@testing-library/preact'
import { h } from 'preact'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SEED_MODELS } from '../mock/seed.js'
import { Composer, buildTurnBody } from './Composer.js'
import { ModelPicker } from './ModelPicker.js'

afterEach(cleanup)

function draw(overrides: Partial<Parameters<typeof Composer>[0]> = {}) {
  const onSend = vi.fn()
  const onStop = vi.fn()
  render(
    h(Composer, {
      running: false,
      models: SEED_MODELS,
      defaultModel: 'qwen3:32b',
      defaultOrchestrator: false,
      onSend,
      onStop,
      ...overrides,
    }),
  )
  return { onSend, onStop, box: screen.getByLabelText('Message') as HTMLTextAreaElement }
}

describe('buildTurnBody', () => {
  it('trims and includes only what is set', () => {
    expect(buildTurnBody('  hi  ', 'code', undefined, true)).toEqual({
      text: 'hi',
      skill: 'code',
      orchestrator: true,
    })
    expect(buildTurnBody('hi', 'auto', 'm', false)).toEqual({
      text: 'hi',
      skill: 'auto',
      orchestrator: false,
      model: 'm',
    })
    expect(StartTurnBodySchema.safeParse(buildTurnBody('x', 'research', 'm', false)).success).toBe(
      true,
    )
  })
})

describe('Composer key handling', () => {
  it('Enter sends and clears; the body carries the defaults', () => {
    const { onSend, box } = draw()
    fireEvent.input(box, { target: { value: 'research this' } })
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(onSend).toHaveBeenCalledWith({
      text: 'research this',
      skill: 'auto',
      orchestrator: false,
      model: 'qwen3:32b',
    })
    expect(box.value).toBe('')
  })

  it('Shift+Enter does not send', () => {
    const { onSend, box } = draw()
    fireEvent.input(box, { target: { value: 'line one' } })
    fireEvent.keyDown(box, { key: 'Enter', shiftKey: true })
    expect(onSend).not.toHaveBeenCalled()
    expect(box.value).toBe('line one')
  })

  it('Enter on empty or blank text does nothing', () => {
    const { onSend, box } = draw()
    fireEvent.keyDown(box, { key: 'Enter' })
    fireEvent.input(box, { target: { value: '   ' } })
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(onSend).not.toHaveBeenCalled()
    expect((screen.getByLabelText('Send') as HTMLButtonElement).disabled).toBe(true)
  })

  it('does not send while a turn runs and shows Stop instead', () => {
    const { onSend, onStop, box } = draw({ running: true })
    fireEvent.input(box, { target: { value: 'more' } })
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(onSend).not.toHaveBeenCalled()
    fireEvent.click(screen.getByLabelText('Stop'))
    expect(onStop).toHaveBeenCalledOnce()
    expect(screen.queryByLabelText('Send')).toBeNull()
  })

  it('the send button sends', () => {
    const { onSend, box } = draw()
    fireEvent.input(box, { target: { value: 'go' } })
    fireEvent.click(screen.getByLabelText('Send'))
    expect(onSend).toHaveBeenCalledOnce()
  })
})

describe('Composer controls', () => {
  it('sends the chosen skill, model and orchestrator setting', () => {
    const { onSend, box } = draw()
    fireEvent.click(screen.getByText('code'))
    expect(screen.getByText('code').getAttribute('aria-checked')).toBe('true')
    fireEvent.click(screen.getByLabelText('Orchestrator mode'))
    fireEvent.click(screen.getByText('qwen3:32b'))
    fireEvent.click(screen.getByText('gemma3:12b'))
    fireEvent.input(box, { target: { value: 'fix it' } })
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(onSend).toHaveBeenCalledWith({
      text: 'fix it',
      skill: 'code',
      orchestrator: true,
      model: 'gemma3:12b',
    })
  })

  it('starts with the default orchestrator setting', () => {
    draw({ defaultOrchestrator: true, defaultModel: undefined })
    expect((screen.getByLabelText('Orchestrator mode') as HTMLInputElement).checked).toBe(true)
    expect(screen.getByText('Default')).toBeTruthy()
  })
})

describe('ModelPicker', () => {
  it('lists tier, context and loaded state, and closes on pick, Escape and outside click', () => {
    const onChange = vi.fn()
    render(h(ModelPicker, { models: SEED_MODELS as ModelSummary[], value: 'qwen3:32b', onChange }))
    fireEvent.click(screen.getByRole('button', { name: /Model/ }))
    expect(screen.getByText('standard')).toBeTruthy()
    expect(screen.getByText('64k ctx · 19.8 GB')).toBeTruthy()
    expect(screen.getByLabelText('loaded')).toBeTruthy()
    expect(screen.getAllByLabelText('not loaded')).toHaveLength(2)
    expect(screen.getByText('42.5 GB')).toBeTruthy()
    fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Escape' })
    expect(screen.queryByRole('listbox')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /Model/ }))
    fireEvent.pointerDown(document.body)
    expect(screen.queryByRole('listbox')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /Model/ }))
    fireEvent.click(screen.getByText('llama3.3:70b'))
    expect(onChange).toHaveBeenCalledWith('llama3.3:70b')
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  it('says so when there are no models', () => {
    render(h(ModelPicker, { models: [], value: undefined, onChange: vi.fn() }))
    fireEvent.click(screen.getByRole('button', { name: /Model/ }))
    expect(screen.getByText('No models found yet')).toBeTruthy()
  })
})
