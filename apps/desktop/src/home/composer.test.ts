// @vitest-environment happy-dom
/* eslint-disable @typescript-eslint/no-unnecessary-type-assertion -- tests poke at partial doubles */
import { StartTurnBodySchema, type ModelSummary } from '@sirus/app-api'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact'
import { h } from 'preact'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SEED_MODELS } from '../mock/seed.js'
import { Composer, buildTurnBody } from './Composer.js'
import { ModelPicker } from './ModelPicker.js'

afterEach(cleanup)

function draw(overrides: Partial<Parameters<typeof Composer>[0]> = {}) {
  const onSend = vi.fn().mockResolvedValue(true)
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
    fireEvent.click(screen.getByRole('radio', { name: 'code' }))
    expect(screen.getByRole('radio', { name: 'code' }).getAttribute('aria-checked')).toBe('true')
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

describe('Composer failed sends', () => {
  it('puts the text back when the send fails', async () => {
    const onSend = vi.fn().mockResolvedValue(false)
    const { box } = draw({ onSend })
    fireEvent.input(box, { target: { value: 'keep me' } })
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(box.value).toBe('')
    await waitFor(() => {
      expect(box.value).toBe('keep me')
    })
  })

  it('does not overwrite text typed while the send was in flight', async () => {
    let settle: (ok: boolean) => void = () => undefined
    const onSend = vi.fn(() => new Promise<boolean>((resolve) => (settle = resolve)))
    const { box } = draw({ onSend })
    fireEvent.input(box, { target: { value: 'first' } })
    fireEvent.keyDown(box, { key: 'Enter' })
    fireEvent.input(box, { target: { value: 'second' } })
    settle(false)
    await Promise.resolve()
    await Promise.resolve()
    expect(box.value).toBe('second')
  })

  it('ignores a second Enter while the first send is in flight', () => {
    const onSend = vi.fn(() => new Promise<boolean>(() => undefined))
    const { box } = draw({ onSend })
    fireEvent.input(box, { target: { value: 'once' } })
    fireEvent.keyDown(box, { key: 'Enter' })
    fireEvent.input(box, { target: { value: 'once' } })
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(onSend).toHaveBeenCalledTimes(1)
  })

  it('ignores the IME-commit Enter (keyCode 229)', () => {
    const { onSend, box } = draw()
    fireEvent.input(box, { target: { value: 'にほん' } })
    fireEvent.keyDown(box, { key: 'Enter', keyCode: 229 })
    expect(onSend).not.toHaveBeenCalled()
  })
})

describe('Composer skills', () => {
  it('tints the composer and changes the placeholder per skill', () => {
    const { box } = draw()
    const tint = (): string | null | undefined =>
      box.closest('.composer')?.getAttribute('data-skill')
    expect(tint()).toBe('auto')
    expect(box.placeholder).toBe('Ask SIRUS anything')
    const expected = {
      code: ['code', 'Describe the change you want'],
      research: ['research', 'What should SIRUS find out?'],
      computer: ['computer', 'What should SIRUS do on your Mac?'],
    } as const
    for (const [label, [skill, placeholder]] of Object.entries(expected)) {
      fireEvent.click(screen.getByRole('radio', { name: label }))
      expect(tint()).toBe(skill)
      expect(box.placeholder).toBe(placeholder)
    }
  })

  it('shows a skill icon inside the composer, coloured by the skill', () => {
    const { box } = draw()
    const inside = (): Element | null =>
      box.closest('.composer')?.querySelector('.composer-skill') ?? null
    expect(inside()).toBeNull()
    fireEvent.click(screen.getByRole('radio', { name: 'code' }))
    expect(inside()?.querySelector('svg')).not.toBeNull()
    expect(inside()?.getAttribute('aria-hidden')).toBe('true')
  })

  it('gives every skill an icon and a label', () => {
    draw()
    const radios = screen.getAllByRole('radio')
    expect(radios).toHaveLength(5)
    for (const radio of radios) expect(radio.querySelector('svg')).not.toBeNull()
  })
})

describe('ModelPicker', () => {
  const open = (): void => {
    fireEvent.click(screen.getByRole('button', { name: /Model/ }))
  }

  it('groups by tier and shows context, size and the selected check', () => {
    render(
      h(ModelPicker, {
        models: SEED_MODELS as ModelSummary[],
        value: 'qwen3:32b',
        onChange: vi.fn(),
      }),
    )
    open()
    expect(['Fast', 'Balanced', 'Large'].map((t) => screen.getByText(t))).toHaveLength(3)
    expect(screen.getByText('64k ctx · 19.8 GB')).toBeTruthy()
    expect(screen.getByText('42.5 GB')).toBeTruthy()
    expect(screen.getByLabelText('loaded')).toBeTruthy()
    expect(screen.getAllByLabelText('not loaded')).toHaveLength(2)
    const options = screen.getAllByRole('option')
    expect(options.map((o) => o.getAttribute('aria-selected'))).toEqual(['false', 'true', 'false'])
    expect(options[1]?.querySelector('.opt-check')).not.toBeNull()
  })

  it('closes on pick, Escape (returning focus) and outside click', () => {
    const onChange = vi.fn()
    render(h(ModelPicker, { models: SEED_MODELS as ModelSummary[], value: 'qwen3:32b', onChange }))
    open()
    fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Escape' })
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: /Model/ }))
    open()
    fireEvent.pointerDown(document.body)
    expect(screen.queryByRole('listbox')).toBeNull()
    open()
    fireEvent.click(screen.getByText('llama3.3:70b'))
    expect(onChange).toHaveBeenCalledWith('llama3.3:70b')
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  it('moves with the arrow keys, wraps nowhere past the ends, and Enter picks', () => {
    const onChange = vi.fn()
    render(h(ModelPicker, { models: SEED_MODELS as ModelSummary[], value: 'qwen3:32b', onChange }))
    open()
    const list = screen.getByRole('listbox')
    const options = screen.getAllByRole('option')
    expect(document.activeElement).toBe(options[1])
    fireEvent.keyDown(list, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(options[2])
    fireEvent.keyDown(list, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(options[2])
    fireEvent.keyDown(list, { key: 'Home' })
    expect(document.activeElement).toBe(options[0])
    fireEvent.keyDown(list, { key: 'ArrowUp' })
    expect(document.activeElement).toBe(options[0])
    fireEvent.keyDown(list, { key: 'End' })
    expect(document.activeElement).toBe(options[2])
    fireEvent.keyDown(list, { key: 'Enter' })
    expect(onChange).toHaveBeenCalledWith('llama3.3:70b')
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  it('says so when there are no models', () => {
    render(h(ModelPicker, { models: [], value: undefined, onChange: vi.fn() }))
    open()
    expect(screen.getByText('No models found yet')).toBeTruthy()
  })
})
