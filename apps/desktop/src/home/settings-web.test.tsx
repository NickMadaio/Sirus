/* eslint-disable @typescript-eslint/no-non-null-assertion -- rows are known to exist */
// @vitest-environment happy-dom
import type { BrowserInfo, SearchKeyProvider, SearchToolsInfo, Settings } from '@sirus/app-api'
import { AppApiError } from '@sirus/app-api'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/preact'
import { h } from 'preact'
import { useState } from 'preact/hooks'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SearchSection } from './settings-sections/search.js'
import type { SectionProps, WebApi } from './settings-sections/types.js'

afterEach(cleanup)

const base: Settings = {
  runtime: { kind: 'ollama', baseUrl: 'http://127.0.0.1:11434' },
  orchestrator: false,
  search: { ddgs: true },
  shortcut: 'Control+Option+Space',
  workspaceRoots: [],
  browser: { enabled: true },
}

interface Setup {
  readonly browser?: BrowserInfo | null
  readonly tools?: SearchToolsInfo | null
  readonly settings?: Settings
  readonly saved?: readonly SearchKeyProvider[]
  readonly setKey?: (provider: SearchKeyProvider, key: string) => Promise<unknown>
}

function webApi(setup: Setup) {
  const calls = {
    install: vi.fn(() => Promise.resolve()),
    remove: vi.fn(() => Promise.resolve()),
    toolsInstall: vi.fn(() => Promise.resolve()),
    toolsRemove: vi.fn(() => Promise.resolve()),
    set: vi.fn(setup.setKey ?? (() => Promise.resolve({}))),
    unset: vi.fn(() => Promise.resolve({})),
    refresh: vi.fn(() => Promise.resolve()),
  }
  const saved = setup.saved ?? []
  const web: WebApi = {
    browser: setup.browser === undefined ? { status: 'missing', enabled: true } : setup.browser,
    searchTools: setup.tools === undefined ? { status: 'missing', enabled: true } : setup.tools,
    refresh: calls.refresh,
    client: {
      browser: { info: vi.fn(), install: calls.install, remove: calls.remove },
      searchTools: { info: vi.fn(), install: calls.toolsInstall, remove: calls.toolsRemove },
      searchKeys: {
        list: () =>
          Promise.resolve(
            (['brave', 'tavily', 'exa'] as const).map((p) => ({
              provider: p,
              set: saved.includes(p),
            })),
          ),
        set: calls.set,
        remove: calls.unset,
      },
    } as unknown as WebApi['client'],
  }
  return { web, calls }
}

function mount(setup: Setup = {}) {
  const made = webApi(setup)
  const drafts: Settings[] = []
  const Wrapped = () => {
    const [draft, setDraft] = useState<Settings>(setup.settings ?? base)
    const props = {
      draft,
      onChange: (next: Settings) => {
        drafts.push(next)
        setDraft(next)
      },
      web: made.web,
    } as unknown as SectionProps
    return h(SearchSection, props)
  }
  render(h(Wrapped, {}))
  return { ...made, drafts }
}

describe('Settings > Web search > Browser', () => {
  it('has a switch bound to the draft, with the plain hint', () => {
    const { drafts } = mount({ settings: { ...base, browser: { enabled: false } } })
    const toggle = screen.getByRole('switch', { name: 'Let SIRUS use its own browser' })
    expect(toggle.getAttribute('aria-checked')).toBe('false')
    expect(screen.getByText(/Reads pages that need JavaScript/)).toBeTruthy()
    expect(screen.getByText(/Never types passwords\./)).toBeTruthy()
    fireEvent.click(toggle)
    expect(drafts.at(-1)?.browser).toEqual({ enabled: true })
  })

  it('offers the install when saved on and missing, and calls it', async () => {
    const { calls } = mount()
    fireEvent.click(screen.getByRole('button', { name: 'Install browser (about 110 MB)' }))
    await waitFor(() => {
      expect(calls.install).toHaveBeenCalledTimes(1)
    })
    expect(calls.refresh).toHaveBeenCalled()
  })

  it('asks to save first when the switch is on but not saved', () => {
    mount({ browser: { status: 'missing', enabled: false } })
    expect(screen.queryByRole('button', { name: /Install browser/ })).toBeNull()
    expect(screen.getByText('Press Save to turn this on, then you can install it.')).toBeTruthy()
  })

  it('shows phase and megabytes while downloading', () => {
    mount({
      browser: {
        status: 'downloading',
        enabled: true,
        progress: { phase: 'download', receivedBytes: 33_600_000, totalBytes: 112_000_000 },
      },
    })
    expect(screen.getByText('Downloading · 34 of 112 MB')).toBeTruthy()
    expect(
      screen.getByRole('progressbar', { name: 'Download progress' }).getAttribute('aria-valuenow'),
    ).toBe('30')
  })

  it('shows Ready with the version, and removes only after confirming', async () => {
    const { calls } = mount({
      browser: { status: 'ready', enabled: true, version: '131.0.1' },
    })
    expect(screen.getByText('Ready · Chromium 131.0.1')).toBeTruthy()
    fireEvent.click(screen.getAllByRole('button', { name: 'Remove' })[0]!)
    expect(screen.getByText('Removes the browser and its saved logins/cookies.')).toBeTruthy()
    expect(calls.remove).not.toHaveBeenCalled()
    const dialog = screen.getByRole('alertdialog')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove' }))
    await waitFor(() => {
      expect(calls.remove).toHaveBeenCalledTimes(1)
    })
  })

  it('shows an error inline with a Retry', async () => {
    const { calls } = mount({
      browser: { status: 'error', enabled: true, error: 'The download failed.' },
    })
    expect(screen.getByText('The download failed.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await waitFor(() => {
      expect(calls.install).toHaveBeenCalled()
    })
  })

  it('shows a failed install call in place', async () => {
    const { calls } = mount()
    calls.install.mockRejectedValueOnce(
      new AppApiError('browser_disabled', 'Turn it on first.', 409),
    )
    fireEvent.click(screen.getByRole('button', { name: 'Install browser (about 110 MB)' }))
    expect((await screen.findByRole('alert')).textContent).toBe('Turn it on first.')
  })
})

describe('Settings > Web search > Search', () => {
  it('lists the chain in order with each state', () => {
    mount()
    const list = screen.getByText('SearXNG, if you run one').closest('ol')!
    const titles = within(list)
      .getAllByRole('listitem', { hidden: false })
      .filter((li) => li.classList.contains('src'))
      .map((li) => li.querySelector('.src-title')?.textContent)
    expect(titles).toEqual([
      'SearXNG, if you run one',
      'Your own search key',
      'Tavily without a key',
      'Local search tools',
      'Search through the browser',
      'Wikipedia and quick answers',
    ])
    expect(screen.getByText('Always on. Good for facts, not for news.')).toBeTruthy()
  })

  it('toggles keyless Tavily with its plain hint', () => {
    const { drafts } = mount()
    expect(
      screen.getByText('Sends your search words to Tavily. Free and rate-limited.'),
    ).toBeTruthy()
    fireEvent.click(screen.getByRole('switch', { name: 'Use Tavily without a key' }))
    expect(drafts.at(-1)?.search.cloudKeyless).toBe(false)
  })

  it('installs the local search tools, with progress and Ready like the browser', async () => {
    const { calls } = mount()
    fireEvent.click(screen.getByRole('button', { name: 'Install (about 100 MB)' }))
    await waitFor(() => {
      expect(calls.toolsInstall).toHaveBeenCalled()
    })
    cleanup()
    mount({
      tools: {
        status: 'downloading',
        enabled: true,
        progress: { phase: 'verify', receivedBytes: 1 },
      },
    })
    expect(screen.getByText('Checking')).toBeTruthy()
    cleanup()
    const ready = mount({ tools: { status: 'ready', enabled: true } })
    fireEvent.click(screen.getAllByRole('button', { name: 'Remove' })[0]!)
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Remove' }))
    await waitFor(() => {
      expect(ready.calls.toolsRemove).toHaveBeenCalled()
    })
  })

  it('disables the browser fallback until the browser is ready', () => {
    mount()
    const toggle = screen.getByRole<HTMLButtonElement>('switch', {
      name: 'Search through the browser as a last resort',
    })
    expect(toggle.disabled).toBe(true)
    expect(screen.getByText('Needs the browser above to be installed and ready.')).toBeTruthy()
    expect(screen.getByText('Slow and limited. Used only when nothing else answers.')).toBeTruthy()
    cleanup()
    const ready = mount({ browser: { status: 'ready', enabled: true, version: '1' } })
    const on = screen.getByRole<HTMLButtonElement>('switch', {
      name: 'Search through the browser as a last resort',
    })
    expect(on.disabled).toBe(false)
    fireEvent.click(on)
    expect(ready.drafts.at(-1)?.search.browserFallback).toBe(false)
  })

  it('keeps the SearXNG field', () => {
    mount()
    expect(document.querySelector('input[type="url"]')).toBeTruthy()
  })
})

describe('Settings > Web search > keys', () => {
  it('shows Key saved from the core, and never a key', async () => {
    mount({ saved: ['brave'] })
    expect(await screen.findByText('Key saved')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Remove the Brave key' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Set the Tavily key' })).toBeTruthy()
    expect(screen.getByText('Tavily has a free plan.')).toBeTruthy()
  })

  it('sets a key from a password field, sends it, then shows Key saved with the field gone', async () => {
    const { calls } = mount()
    fireEvent.click(screen.getByRole('button', { name: 'Set the Exa key' }))
    const field = screen.getByLabelText<HTMLInputElement>('Exa API key')
    expect(field.type).toBe('password')
    fireEvent.input(field, { target: { value: ' exa-secret-key ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save key' }))
    await screen.findByText('Key saved')
    expect(calls.set).toHaveBeenCalledWith('exa', 'exa-secret-key')
    expect(screen.queryByLabelText('Exa API key')).toBeNull()
    expect(document.body.innerHTML).not.toContain('exa-secret-key')
  })

  it('removes a saved key', async () => {
    const { calls } = mount({ saved: ['tavily'] })
    fireEvent.click(await screen.findByRole('button', { name: 'Remove the Tavily key' }))
    await waitFor(() => {
      expect(calls.unset).toHaveBeenCalledWith('tavily')
    })
    await screen.findByRole('button', { name: 'Set the Tavily key' })
  })

  it('tells people on a system with no keychain to use the environment variable', async () => {
    mount({
      setKey: () => Promise.reject(new AppApiError('unsupported', 'No keychain.', 501)),
    })
    fireEvent.click(screen.getByRole('button', { name: 'Set the Brave key' }))
    fireEvent.input(screen.getByLabelText('Brave API key'), { target: { value: 'abcdefgh1' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save key' }))
    expect((await screen.findByRole('alert')).textContent).toMatch(/SIRUS_BRAVE_API_KEY/)
  })

  it('cancels without sending', () => {
    const { calls } = mount()
    fireEvent.click(screen.getByRole('button', { name: 'Set the Brave key' }))
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByLabelText('Brave API key')).toBeNull()
    expect(calls.set).not.toHaveBeenCalled()
  })
})
