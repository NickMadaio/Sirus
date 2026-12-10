import { describe, expect, it, vi } from 'vitest'
import { createMockCore } from '../mock/mock-core.js'
import { START_PLAN_TEXT } from './mode-state.js'
import { createStore } from './store.js'

const flush = async (times = 40): Promise<void> => {
  for (let i = 0; i < times; i += 1) await new Promise((resolve) => setTimeout(resolve, 0))
}

async function openStore(settingsMode?: 'auto' | 'ask') {
  const core = createMockCore({ speed: Infinity })
  if (settingsMode !== undefined) {
    await core.putSettings({
      ...(await core.settings()),
      permissions: { defaultMode: settingsMode },
    })
  }
  const store = createStore(core)
  await store.refresh()
  return { core, store }
}

describe('the chat mode in the store', () => {
  it('is the default from settings until the chat has its own', async () => {
    const { store } = await openStore()
    await store.openSession('s_seed_2')
    expect(store.currentMode()).toBe('smart')
    const auto = await openStore('auto')
    await auto.store.openSession('s_seed_2')
    expect(auto.store.currentMode()).toBe('auto')
  })

  it('changes the open chat through the core and shows it', async () => {
    const { core, store } = await openStore()
    await store.openSession('s_seed_2')
    await store.setMode('plan')
    expect(store.currentMode()).toBe('plan')
    expect((await core.session('s_seed_2')).session.mode).toBe('plan')
  })

  it('keeps a mode picked in a draft and gives it to the chat when it is created', async () => {
    const { core, store } = await openStore()
    store.startDraft()
    await store.setMode('auto')
    expect(store.currentMode()).toBe('auto')
    expect(store.draftMode.value).toBe('auto')
    const made = await store.newSession()
    expect(made?.mode).toBe('auto')
    expect(store.draftMode.value).toBeNull()
    expect(store.currentMode()).toBe('auto')
    expect((await core.session(made?.id ?? '')).session.mode).toBe('auto')
  })

  it('forgets the draft mode when a new draft starts', async () => {
    const { store } = await openStore()
    store.startDraft()
    await store.setMode('plan')
    store.startDraft()
    expect(store.draftMode.value).toBeNull()
    expect(store.currentMode()).toBe('smart')
  })

  it('does not create a chat in the wrong mode when the mode could not be set', async () => {
    const { core } = await openStore()
    const failing = createStore({
      ...core,
      patchSession: () => Promise.reject(new Error('no')),
    })
    await failing.refresh()
    failing.startDraft()
    await failing.setMode('plan')
    expect(await failing.newSession()).toBeNull()
    expect(failing.error.value).toBe('no')
  })
})

describe('Start after a plan', () => {
  it('goes back to the default mode and tells SIRUS to go ahead', async () => {
    const { core, store } = await openStore()
    await store.openSession('s_seed_2')
    await store.setMode('plan')
    const started = vi.spyOn(core, 'startTurn')
    expect(await store.startPlan('s_seed_2')).toBe(true)
    expect(store.currentMode()).toBe('smart')
    expect(started).toHaveBeenCalledWith('s_seed_2', { text: START_PLAN_TEXT })
    await flush()
  })

  it('goes back to edits when the chat was in edits before the plan', async () => {
    const { store } = await openStore()
    await store.openSession('s_seed_2')
    await store.setMode('edits')
    await store.setMode('plan')
    await store.startPlan('s_seed_2')
    expect(store.currentMode()).toBe('edits')
    await flush()
  })

  it('goes to the settings default when the plan began in another mode', async () => {
    const { store } = await openStore('ask')
    await store.openSession('s_seed_2')
    await store.setMode('auto')
    await store.setMode('plan')
    await store.startPlan('s_seed_2')
    expect(store.currentMode()).toBe('ask')
    await flush()
  })

  it('remembers the mode a draft came from', async () => {
    const { store } = await openStore()
    store.startDraft()
    await store.setMode('edits')
    await store.setMode('plan')
    const made = await store.newSession()
    await store.startPlan(made?.id ?? '')
    expect(store.currentMode()).toBe('edits')
    await flush()
  })
})
