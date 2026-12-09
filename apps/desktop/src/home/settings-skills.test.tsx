/* eslint-disable @typescript-eslint/no-non-null-assertion -- rows are known to exist */
// @vitest-environment happy-dom
import { AppApiError, type Settings, type SkillInfo } from '@sirus/app-api'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/preact'
import { h } from 'preact'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SettingsPage } from './settings-page.js'
import type { SkillsApi } from './settings-sections/types.js'

afterEach(() => {
  cleanup()
  delete window.__SIRUS__
})

const base: Settings = {
  runtime: { kind: 'ollama', baseUrl: 'http://127.0.0.1:11434' },
  orchestrator: false,
  search: { ddgs: true },
  shortcut: 'Control+Option+Space',
  workspaceRoots: [],
}

const skill = (name: string, extra: Partial<SkillInfo> = {}): SkillInfo => ({
  name,
  description: `${name} does a thing`,
  source: 'global',
  folder: `/Users/sam/SIRUS/Skills/${name}`,
  enabled: true,
  ...extra,
})

const LIST: readonly SkillInfo[] = [
  skill('commit-message'),
  skill('release-checklist', {
    source: 'project',
    folder: '/code/app/.sirus/skills/release-checklist',
  }),
  skill('broken', { enabled: false, problems: ['description is missing.'] }),
]

function api(list: readonly SkillInfo[] = LIST): SkillsApi & {
  list: ReturnType<typeof vi.fn>
  create: ReturnType<typeof vi.fn>
} {
  return {
    list: vi.fn().mockResolvedValue(list),
    create: vi.fn((body: { name: string }) => Promise.resolve(skill(body.name))),
  }
}

async function open(
  settings: Settings = base,
  skillsApi: SkillsApi | undefined = api(),
  onSave: (next: Settings) => Promise<string | null> | undefined = () => undefined,
) {
  render(h(SettingsPage, { settings, models: [], onSave, onClose: vi.fn(), skillsApi }))
  fireEvent.click(screen.getByRole('button', { name: 'Skills' }))
  await screen.findByRole('heading', { name: 'Skills' })
}

describe('Settings > Skills', () => {
  it('lists skills with a badge and a switch, and the broken ones apart', async () => {
    await open()
    const list = await screen.findByRole('list', { name: 'Skills' })
    const rows = within(list).getAllByRole('listitem')
    expect(rows).toHaveLength(2)
    expect(within(rows[0]!).getByText('Yours')).toBeTruthy()
    expect(within(rows[1]!).getByText('Project')).toBeTruthy()
    expect(
      screen.getByRole('switch', { name: 'commit-message' }).getAttribute('aria-checked'),
    ).toBe('true')
    expect(screen.getByText('Couldn’t load')).toBeTruthy()
    expect(screen.getByText('description is missing.')).toBeTruthy()
    expect(screen.queryByRole('switch', { name: 'broken' })).toBeNull()
  })

  it('shows skills that are off in the settings as off, and saves the toggles', async () => {
    const onSave = vi.fn().mockResolvedValue(null)
    await open({ ...base, skills: { disabled: ['release-checklist'] } }, api(), onSave)
    await screen.findByRole('switch', { name: 'commit-message' })
    expect(
      screen.getByRole('switch', { name: 'release-checklist' }).getAttribute('aria-checked'),
    ).toBe('false')
    expect(screen.queryByText('Save')).toBeNull()
    fireEvent.click(screen.getByRole('switch', { name: 'commit-message' }))
    fireEvent.click(screen.getByRole('switch', { name: 'release-checklist' }))
    fireEvent.click(screen.getByText('Save'))
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({ skills: { disabled: ['commit-message'] } }),
    )
  })

  it('discards a toggle', async () => {
    await open()
    fireEvent.click(await screen.findByRole('switch', { name: 'commit-message' }))
    fireEvent.click(screen.getByText('Discard'))
    expect(
      screen.getByRole('switch', { name: 'commit-message' }).getAttribute('aria-checked'),
    ).toBe('true')
  })

  it('says why a save failed and keeps the edit', async () => {
    const onSave = vi.fn().mockResolvedValue('A reply is still running. Wait, then save again.')
    await open(base, api(), onSave)
    fireEvent.click(await screen.findByRole('switch', { name: 'commit-message' }))
    fireEvent.click(screen.getByText('Save'))
    expect((await screen.findByRole('alert')).textContent).toMatch(/still running/)
    expect(screen.getByText('Unsaved changes')).toBeTruthy()
  })

  it('has an empty state that names the folder, with the home folder abbreviated', async () => {
    await open(base, api([]))
    expect(await screen.findByText(/No skills yet/)).toBeTruthy()
    expect(screen.getByText('~/SIRUS/Skills')).toBeTruthy()
    expect(screen.getByRole('button', { name: /New skill/ })).toBeTruthy()
  })

  it('offers to try again when the skills cannot be read', async () => {
    const source = api()
    source.list.mockRejectedValueOnce(new Error('down'))
    await open(base, source)
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('switch', { name: 'commit-message' })).toBeTruthy()
  })

  it('says so where there is no core', async () => {
    render(
      h(SettingsPage, { settings: base, models: [], onSave: () => undefined, onClose: vi.fn() }),
    )
    fireEvent.click(screen.getByRole('button', { name: 'Skills' }))
    expect(await screen.findByText(/need the SIRUS core/)).toBeTruthy()
  })
})

describe('Settings > Skills folder button', () => {
  it('opens the folder the skills live in, when the shell can', async () => {
    const revealFolder = vi.fn().mockResolvedValue(undefined)
    window.__SIRUS__ = { revealFolder }
    await open()
    await screen.findByRole('switch', { name: 'commit-message' })
    fireEvent.click(screen.getByRole('button', { name: 'Open skills folder' }))
    expect(revealFolder).toHaveBeenCalledWith('/Users/sam/SIRUS/Skills')
  })

  it('reports a folder that would not open', async () => {
    window.__SIRUS__ = { revealFolder: vi.fn().mockRejectedValue(new Error('no')) }
    await open()
    await screen.findByRole('switch', { name: 'commit-message' })
    fireEvent.click(screen.getByRole('button', { name: 'Open skills folder' }))
    expect(await screen.findByText(/could not open the skills folder/)).toBeTruthy()
  })

  it('is hidden without the shell hook', async () => {
    await open()
    await screen.findByRole('switch', { name: 'commit-message' })
    expect(screen.queryByRole('button', { name: 'Open skills folder' })).toBeNull()
  })
})

describe('Settings > New skill', () => {
  const openCard = async (source = api()) => {
    await open(base, source)
    await screen.findByRole('switch', { name: 'commit-message' })
    fireEvent.click(screen.getByRole('button', { name: /New skill/ }))
    const form = screen.getByRole('form', { name: 'New skill' })
    return {
      source,
      form,
      name: within(form).getByLabelText<HTMLInputElement>(/Name/),
      description: within(form).getByLabelText<HTMLInputElement>(/Description/),
      make: within(form).getByRole<HTMLButtonElement>('button', { name: 'Make skill' }),
    }
  }

  it('checks the name as it is typed', async () => {
    const { name, description, make } = await openCard()
    expect(make.disabled).toBe(true)
    fireEvent.input(name, { target: { value: 'Bad Name' } })
    expect(screen.getByText(/lowercase letters, digits and hyphens, starting/)).toBeTruthy()
    expect(name.getAttribute('aria-invalid')).toBe('true')
    fireEvent.input(description, { target: { value: 'Does it' } })
    expect(make.disabled).toBe(true)
    fireEvent.input(name, { target: { value: 'good-name' } })
    expect(name.getAttribute('aria-invalid')).toBe('false')
    expect(make.disabled).toBe(false)
  })

  it('makes the skill, closes, reloads the list and says where it is', async () => {
    const { source, form, name, description } = await openCard()
    fireEvent.input(name, { target: { value: 'new-one' } })
    fireEvent.input(description, { target: { value: ' Does it ' } })
    fireEvent.submit(form)
    await waitFor(() => {
      expect(source.create).toHaveBeenCalledWith({ name: 'new-one', description: 'Does it' })
    })
    await waitFor(() => {
      expect(screen.queryByRole('form', { name: 'New skill' })).toBeNull()
    })
    expect(screen.getByText(/~\/SIRUS\/Skills\/new-one\/SKILL.md/)).toBeTruthy()
    expect(source.list.mock.calls.length).toBeGreaterThan(1)
  })

  it('explains a name that is taken, and keeps the card', async () => {
    const source = api()
    source.create.mockRejectedValueOnce(new AppApiError('conflict', 'exists', 409))
    const { form, name, description } = await openCard(source)
    fireEvent.input(name, { target: { value: 'commit-message' } })
    fireEvent.input(description, { target: { value: 'x' } })
    fireEvent.submit(form)
    expect((await screen.findByRole('alert')).textContent).toMatch(/already exists/)
    expect(screen.getByRole('form', { name: 'New skill' })).toBeTruthy()
  })

  it('shows what the core said for a bad request, and a plain note otherwise', async () => {
    const source = api()
    source.create.mockRejectedValueOnce(new AppApiError('validation', 'Name is reserved.', 400))
    source.create.mockRejectedValueOnce(new Error('network'))
    const { form, name, description } = await openCard(source)
    fireEvent.input(name, { target: { value: 'a' } })
    fireEvent.input(description, { target: { value: 'x' } })
    fireEvent.submit(form)
    expect((await screen.findByRole('alert')).textContent).toBe('Name is reserved.')
    fireEvent.submit(form)
    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toMatch(/Could not make the skill/)
    })
  })

  it('Escape closes the card and leaves the page open', async () => {
    const { name } = await openCard()
    fireEvent.keyDown(name, { key: 'Escape' })
    expect(screen.queryByRole('form', { name: 'New skill' })).toBeNull()
    expect(screen.getByRole('dialog', { name: 'Settings' })).toBeTruthy()
  })

  it('Cancel closes it too, and an empty submit does nothing', async () => {
    const { form, source } = await openCard()
    fireEvent.submit(form)
    expect(source.create).not.toHaveBeenCalled()
    fireEvent.click(within(form).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('form', { name: 'New skill' })).toBeNull()
  })
})
