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

const openPlus = (): void => {
  fireEvent.click(screen.getByRole('button', { name: 'Mode and options' }))
}
/** Opens the + menu and picks a mode row by its name. */
function pickMode(name: string): void {
  openPlus()
  fireEvent.click(screen.getByRole('menuitemradio', { name: new RegExp(`^${name}`) }))
}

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

describe('buildTurnBody and the orchestrator flag', () => {
  it('sends no flag unless the user used the switch, so the saved setting applies', () => {
    expect('orchestrator' in buildTurnBody('hi', 'auto', undefined, undefined)).toBe(false)
    expect(buildTurnBody('hi', 'auto', undefined, false).orchestrator).toBe(false)
    expect(buildTurnBody('hi', 'auto', undefined, true).orchestrator).toBe(true)
  })
})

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
    pickMode('Code')
    openPlus()
    expect(screen.getByRole('menuitemradio', { name: /^Code/ }).getAttribute('aria-checked')).toBe(
      'true',
    )
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: /Orchestrator mode/ }))
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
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
    openPlus()
    expect(
      screen
        .getByRole('menuitemcheckbox', { name: /Orchestrator mode/ })
        .getAttribute('aria-checked'),
    ).toBe('true')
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
      Code: ['code', 'Describe the change you want'],
      Research: ['research', 'What should SIRUS find out?'],
      Computer: ['computer', 'What should SIRUS do on your Mac?'],
    } as const
    for (const [label, [skill, placeholder]] of Object.entries(expected)) {
      pickMode(label)
      expect(tint()).toBe(skill)
      expect(box.placeholder).toBe(placeholder)
    }
  })

  it('shows a removable chip for a chosen mode and none for Auto', () => {
    const { box } = draw()
    const chip = (): Element | null =>
      box.closest('.composer')?.querySelector('.composer-chip') ?? null
    expect(chip()).toBeNull()
    pickMode('Code')
    expect(chip()?.querySelector('svg')).not.toBeNull()
    expect(chip()?.textContent).toContain('Code')
    expect(chip()?.getAttribute('aria-label')).toBe('Mode: Code')
    fireEvent.click(screen.getByRole('button', { name: 'Back to Auto' }))
    expect(chip()).toBeNull()
    expect(box.closest('.composer')?.getAttribute('data-skill')).toBe('auto')
  })

  it('offers all five modes with an icon and a hint, and the footer note', () => {
    draw()
    openPlus()
    const rows = screen.getAllByRole('menuitemradio')
    expect(rows).toHaveLength(5)
    for (const row of rows) {
      expect(row.querySelector('svg')).not.toBeNull()
      expect(row.querySelector('.plus-hint')?.textContent).not.toBe('')
    }
    expect(rows[0]?.getAttribute('aria-checked')).toBe('true')
    expect(screen.getByText('Runs on your Mac.')).toBeTruthy()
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
    expect(screen.getAllByLabelText('loaded')).toHaveLength(2)
    expect(screen.getAllByLabelText('not loaded')).toHaveLength(2)
    const options = screen.getAllByRole('option')
    expect(options.map((o) => o.getAttribute('aria-selected'))).toEqual([
      'false',
      'false',
      'true',
      'false',
    ])
    expect(options[2]?.querySelector('.opt-check')).not.toBeNull()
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
    expect(document.activeElement).toBe(options[2])
    fireEvent.keyDown(list, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(options[3])
    fireEvent.keyDown(list, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(options[3])
    fireEvent.keyDown(list, { key: 'Home' })
    expect(document.activeElement).toBe(options[0])
    fireEvent.keyDown(list, { key: 'ArrowUp' })
    expect(document.activeElement).toBe(options[0])
    fireEvent.keyDown(list, { key: 'End' })
    expect(document.activeElement).toBe(options[3])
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

describe('Composer picking a model that is not loaded', () => {
  const GIB = 1024 ** 3
  const base = {
    capabilities: { tools: true, vision: false, thinking: false, embedding: false },
    ownedBySirus: false,
  } as const
  const models: readonly ModelSummary[] = [
    { ...base, name: 'hot:4b', sizeBytes: 3 * GIB, loaded: true, contextLength: 8192 },
    {
      ...base,
      name: 'cold:2b',
      sizeBytes: 2 * GIB,
      loaded: false,
      loadFit: { needsBytes: 4 * GIB, fits: true },
    },
    {
      ...base,
      name: 'huge:70b',
      sizeBytes: 40 * GIB,
      loaded: false,
      loadFit: { needsBytes: 50 * GIB, fits: false },
    },
  ]
  const pick = (name: string): void => {
    fireEvent.click(screen.getByRole('button', { name: /Model:/ }))
    fireEvent.click(screen.getByRole('option', { name: new RegExp(name) }))
  }

  it('loads a model that fits at once, shows it, and holds the send until it is loaded', async () => {
    let finish: (value: string | null) => void = () => undefined
    const onLoadModel = vi.fn(
      () =>
        new Promise<string | null>((resolve) => {
          finish = resolve
        }),
    )
    const { onSend, box } = draw({ models, defaultModel: 'hot:4b', onLoadModel })
    pick('cold:2b')
    expect(onLoadModel).toHaveBeenCalledWith('cold:2b')
    const chip = screen.getByRole('button', { name: 'Loading cold:2b…' })
    expect(chip.querySelector('.spinner')).not.toBeNull()
    fireEvent.input(box, { target: { value: 'hello' } })
    expect((screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(onSend).not.toHaveBeenCalled()
    finish(null)
    await waitFor(() => {
      expect((screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement).disabled).toBe(
        false,
      )
    })
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(onSend).toHaveBeenCalledWith(expect.objectContaining({ model: 'cold:2b' }))
  })

  it('says why a load failed and lets the send through', async () => {
    const onLoadModel = vi.fn(() => Promise.resolve('Nothing fits right now.'))
    const { box } = draw({ models, defaultModel: 'hot:4b', onLoadModel })
    pick('cold:2b')
    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toMatch(/Nothing fits right now/)
    })
    fireEvent.input(box, { target: { value: 'hello' } })
    expect((screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement).disabled).toBe(false)
  })

  it("does not try to load a model that won't fit, and loaded ones need no load", () => {
    const onLoadModel = vi.fn(() => Promise.resolve(null))
    draw({ models, defaultModel: 'cold:2b', onLoadModel })
    pick('huge:70b')
    pick('hot:4b')
    expect(onLoadModel).not.toHaveBeenCalled()
  })
})
