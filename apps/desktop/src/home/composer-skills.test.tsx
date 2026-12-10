// @vitest-environment happy-dom
import type { SkillInfo } from '@sirus/app-api'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact'
import { h } from 'preact'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SEED_MODELS } from '../mock/seed.js'
import { Composer, buildTurnBody } from './Composer.js'

afterEach(cleanup)

const skill = (name: string, extra: Partial<SkillInfo> = {}): SkillInfo => ({
  name,
  description: `${name} does things`,
  source: 'global',
  folder: `/Users/sam/SIRUS/Skills/${name}`,
  enabled: true,
  trusted: true,
  ...extra,
})

const LIST = [
  skill('commit-message'),
  skill('code-review'),
  skill('weekly-review'),
  skill('off', { enabled: false }),
  skill('broken', { problems: ['no description'] }),
]

async function draw(overrides: Partial<Parameters<typeof Composer>[0]> = {}) {
  const onSend = vi.fn().mockResolvedValue(true)
  const loadSkills = vi
    .fn()
    .mockResolvedValue({ globalDir: '/Users/sam/SIRUS/Skills', skills: LIST })
  const props = {
    running: false,
    models: SEED_MODELS,
    defaultModel: 'qwen3:32b',
    defaultOrchestrator: false,
    onSend,
    onStop: vi.fn(),
    loadSkills,
    projectId: 'general',
    ...overrides,
  }
  const view = render(h(Composer, props))
  await waitFor(() => {
    expect(props.loadSkills).toHaveBeenCalled()
  })
  // Let the list land in state.
  await Promise.resolve()
  await Promise.resolve()
  return {
    onSend,
    loadSkills: props.loadSkills as ReturnType<typeof vi.fn>,
    box: screen.getByLabelText<HTMLTextAreaElement>('Message'),
    rerender: (next: Partial<Parameters<typeof Composer>[0]>) => {
      view.rerender(h(Composer, { ...props, ...next }))
    },
  }
}

const type = (box: HTMLTextAreaElement, text: string): void => {
  fireEvent.input(box, { target: { value: text } })
}

describe('buildTurnBody with a skill', () => {
  it('adds userSkill only when there is one', () => {
    expect(buildTurnBody('hi', 'auto', undefined, false, 'a-skill')).toMatchObject({
      userSkill: 'a-skill',
    })
    expect(buildTurnBody('hi', 'auto', undefined, false)).not.toHaveProperty('userSkill')
  })
})

describe('Composer skill chip', () => {
  it('picks a skill from the + menu, shows a removable chip and sends it once', async () => {
    const { onSend, box } = await draw()
    fireEvent.click(screen.getByRole('button', { name: 'Mode and options' }))
    expect(screen.queryByRole('menuitemradio', { name: /^off/ })).toBeNull()
    expect(screen.queryByRole('menuitemradio', { name: /^broken/ })).toBeNull()
    fireEvent.click(screen.getByRole('menuitemradio', { name: /commit-message/ }))
    expect(screen.getByRole('group', { name: 'Skill: commit-message' })).toBeTruthy()
    type(box, 'for this diff')
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(onSend.mock.calls[0]?.[0]).toMatchObject({
      text: 'for this diff',
      userSkill: 'commit-message',
    })
    expect(screen.queryByRole('group', { name: 'Skill: commit-message' })).toBeNull()
  })

  it('removes the chip with its button', async () => {
    await draw()
    fireEvent.click(screen.getByRole('button', { name: 'Mode and options' }))
    fireEvent.click(screen.getByRole('menuitemradio', { name: /code-review/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Remove the code-review skill' }))
    expect(screen.queryByRole('group', { name: 'Skill: code-review' })).toBeNull()
  })

  it('refreshes the list when the menu opens', async () => {
    const { loadSkills } = await draw()
    const before = loadSkills.mock.calls.length
    fireEvent.click(screen.getByRole('button', { name: 'Mode and options' }))
    expect(loadSkills.mock.calls.length).toBe(before + 1)
  })

  it('brings the chip back when the send fails', async () => {
    const onSend = vi.fn().mockResolvedValue(false)
    const { box } = await draw({ onSend })
    fireEvent.click(screen.getByRole('button', { name: 'Mode and options' }))
    fireEvent.click(screen.getByRole('menuitemradio', { name: /commit-message/ }))
    type(box, 'try')
    fireEvent.keyDown(box, { key: 'Enter' })
    await waitFor(() => {
      expect(screen.getByRole('group', { name: 'Skill: commit-message' })).toBeTruthy()
    })
    expect(box.value).toBe('try')
  })
})

describe('Composer slash suggestions', () => {
  it('lists skills that match the prefix, as a listbox the field points at', async () => {
    const { box } = await draw()
    type(box, '/co')
    const list = screen.getByRole('listbox', { name: 'Skills' })
    const options = screen.getAllByRole('option')
    expect(options.map((o) => o.textContent)).toEqual([
      expect.stringContaining('/commit-message'),
      expect.stringContaining('/code-review'),
    ])
    expect(list.id).toBe(box.getAttribute('aria-controls'))
    expect(box.getAttribute('aria-activedescendant')).toBe(options[0]?.id)
    expect(options[0]?.getAttribute('aria-selected')).toBe('true')
  })

  it('moves with the arrows, wrapping, and Tab picks into a chip', async () => {
    const { onSend, box } = await draw()
    type(box, '/co')
    fireEvent.keyDown(box, { key: 'ArrowDown' })
    expect(box.getAttribute('aria-activedescendant')).toBe(screen.getAllByRole('option')[1]?.id)
    fireEvent.keyDown(box, { key: 'ArrowDown' })
    expect(screen.getAllByRole('option')[0]?.getAttribute('aria-selected')).toBe('true')
    fireEvent.keyDown(box, { key: 'ArrowUp' })
    fireEvent.keyDown(box, { key: 'Tab' })
    expect(screen.getByRole('group', { name: 'Skill: code-review' })).toBeTruthy()
    expect(box.value).toBe('')
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(onSend).not.toHaveBeenCalled()
  })

  it('Enter picks the highlighted row when the name is only partly typed', async () => {
    const { onSend, box } = await draw()
    type(box, '/comm')
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(screen.getByRole('group', { name: 'Skill: commit-message' })).toBeTruthy()
    expect(onSend).not.toHaveBeenCalled()
  })

  it('a click picks, and Escape closes without touching the text', async () => {
    const { box } = await draw()
    type(box, '/we')
    fireEvent.click(screen.getByRole('option'))
    expect(screen.getByRole('group', { name: 'Skill: weekly-review' })).toBeTruthy()
    type(box, '/co')
    fireEvent.keyDown(box, { key: 'Escape' })
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(box.value).toBe('/co')
    type(box, '/com')
    expect(screen.getByRole('listbox')).toBeTruthy()
  })

  it('shows nothing for no match or once a space is typed', async () => {
    const { box } = await draw()
    type(box, '/zzz')
    expect(screen.queryByRole('listbox')).toBeNull()
    type(box, '/commit-message extra')
    expect(screen.queryByRole('listbox')).toBeNull()
    type(box, 'hello')
    expect(box.getAttribute('aria-controls')).toBeNull()
  })

  it('sends a plain /name untouched: the core takes it off and names the skill', async () => {
    const { onSend, box } = await draw()
    type(box, '/commit-message')
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(onSend.mock.calls[0]?.[0]).toMatchObject({ text: '/commit-message' })
    expect(onSend.mock.calls[0]?.[0]).not.toHaveProperty('userSkill')
  })

  it('sends /name with words untouched too', async () => {
    const { onSend, box } = await draw()
    type(box, '/code-review the last change')
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(onSend.mock.calls[0]?.[0]).toMatchObject({ text: '/code-review the last change' })
    expect(onSend.mock.calls[0]?.[0]).not.toHaveProperty('userSkill')
  })

  it('keeps a chip and a typed /same-name as they are: the core strips it', async () => {
    const { onSend, box } = await draw()
    fireEvent.click(screen.getByRole('button', { name: 'Mode and options' }))
    fireEvent.click(screen.getByRole('menuitemradio', { name: /commit-message/ }))
    type(box, '/commit-message now')
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(onSend.mock.calls[0]?.[0]).toMatchObject({
      text: '/commit-message now',
      userSkill: 'commit-message',
    })
  })

  it('drops the chip when the chat or project changes', async () => {
    const { rerender } = await draw({ sessionId: 's1', projectId: 'p1' })
    fireEvent.click(screen.getByRole('button', { name: 'Mode and options' }))
    fireEvent.click(screen.getByRole('menuitemradio', { name: /commit-message/ }))
    expect(screen.getByRole('group', { name: 'Skill: commit-message' })).toBeTruthy()
    rerender({ sessionId: 's2', projectId: 'p1' })
    await waitFor(() => {
      expect(screen.queryByRole('group', { name: 'Skill: commit-message' })).toBeNull()
    })
  })

  it('drops the chip when the skill is no longer in the list', async () => {
    const loadSkills = vi
      .fn()
      .mockResolvedValueOnce({ globalDir: '/g', skills: LIST })
      .mockResolvedValue({
        globalDir: '/g',
        skills: LIST.filter((s) => s.name !== 'commit-message'),
      })
    await draw({ loadSkills })
    fireEvent.click(screen.getByRole('button', { name: 'Mode and options' }))
    fireEvent.click(screen.getByRole('menuitemradio', { name: /commit-message/ }))
    expect(screen.getByRole('group', { name: 'Skill: commit-message' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Mode and options' }))
    await waitFor(() => {
      expect(screen.queryByRole('group', { name: 'Skill: commit-message' })).toBeNull()
    })
  })

  it('leaves an unknown /name to go as typed', async () => {
    const { onSend, box } = await draw()
    type(box, '/nope hi')
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(onSend.mock.calls[0]?.[0]).toMatchObject({ text: '/nope hi' })
    expect(onSend.mock.calls[0]?.[0]).not.toHaveProperty('userSkill')
  })

  it('does nothing special without a skills loader', () => {
    const onSend = vi.fn().mockResolvedValue(true)
    render(
      h(Composer, {
        running: false,
        models: SEED_MODELS,
        defaultModel: 'qwen3:32b',
        defaultOrchestrator: false,
        onSend,
        onStop: vi.fn(),
      }),
    )
    const box = screen.getByLabelText<HTMLTextAreaElement>('Message')
    type(box, '/co')
    expect(screen.queryByRole('listbox')).toBeNull()
  })
})

describe('the orchestrator switch in the composer', () => {
  const orchestratorRow = (): Promise<HTMLElement> =>
    screen.findByRole('menuitemcheckbox', { name: /Orchestrator mode/ })
  const open = (): void => {
    const trigger = screen.getByRole('button', { name: 'Mode and options' })
    if (trigger.getAttribute('aria-expanded') !== 'true') fireEvent.click(trigger)
  }

  it('shows the setting and tells the app when the switch is used, so it can be saved', async () => {
    const onOrchestratorChange = vi.fn()
    const { rerender } = await draw({ defaultOrchestrator: true, onOrchestratorChange })
    open()
    expect((await orchestratorRow()).getAttribute('aria-checked')).toBe('true')
    fireEvent.click(await orchestratorRow())
    expect(onOrchestratorChange).toHaveBeenCalledWith(false)
    // Once saved, the setting reaches the composer and the switch follows it.
    rerender({ defaultOrchestrator: false, onOrchestratorChange })
    open()
    expect((await orchestratorRow()).getAttribute('aria-checked')).toBe('false')
  })

  it('follows a change made in Settings, even after the switch was used here', async () => {
    const { rerender } = await draw({ defaultOrchestrator: false })
    open()
    fireEvent.click(await orchestratorRow())
    expect((await orchestratorRow()).getAttribute('aria-checked')).toBe('true')
    rerender({ defaultOrchestrator: true })
    rerender({ defaultOrchestrator: false })
    open()
    expect((await orchestratorRow()).getAttribute('aria-checked')).toBe('false')
  })
})

describe('the orchestrator flag a composer sends', () => {
  const send = (box: HTMLTextAreaElement): void => {
    type(box, 'hello')
    fireEvent.keyDown(box, { key: 'Enter' })
  }
  const toggle = async (): Promise<void> => {
    fireEvent.click(screen.getByRole('button', { name: 'Mode and options' }))
    fireEvent.click(await screen.findByRole('menuitemcheckbox', { name: /Orchestrator mode/ }))
  }

  it('sends none until the switch is used here, so the saved setting or auto applies', async () => {
    const { onSend, box } = await draw({ defaultOrchestrator: true })
    send(box)
    expect(onSend.mock.calls[0]?.[0]).not.toHaveProperty('orchestrator')
  })

  it('sends false when the switch was turned off here, and true when turned on', async () => {
    const off = await draw({ defaultOrchestrator: true })
    await toggle()
    send(off.box)
    expect(off.onSend.mock.calls[0]?.[0]).toMatchObject({ orchestrator: false })
    cleanup()
    const on = await draw({ defaultOrchestrator: false })
    await toggle()
    send(on.box)
    expect(on.onSend.mock.calls[0]?.[0]).toMatchObject({ orchestrator: true })
  })

  it('says why the switch cannot be used, and leaves the setting alone', async () => {
    const onOrchestratorChange = vi.fn()
    await draw({
      defaultOrchestrator: true,
      orchestratorNote: 'Not installed — get it in Settings',
      onOrchestratorChange,
    })
    await toggle()
    const row = screen.getByRole('menuitemcheckbox', { name: /Orchestrator mode/ })
    expect(row.textContent).toContain('Not installed — get it in Settings')
    expect(row.getAttribute('aria-checked')).toBe('false')
    expect(onOrchestratorChange).not.toHaveBeenCalled()
  })
})
