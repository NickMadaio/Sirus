import { createToolRegistry, defineTool, toolOk, type ToolDefinition } from '@sirus/contracts'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { callNative, say } from './fake-provider.testing.js'
import { approveAll, createHarness, resultsOf } from './harness.testing.js'

function editTool(preview: ToolDefinition['preview'], name = 'edit_note'): ToolDefinition {
  return defineTool({
    name,
    description: 'Edit a note.',
    inputSchema: z.object({ text: z.string() }),
    tier: 'confirm',
    sideEffects: 'local',
    ...(preview === undefined ? {} : { preview: preview }),
    run: () => Promise.resolve(toolOk('done')),
  })
}

function runWith(preview: ToolDefinition['preview'], name = 'edit_note') {
  return createHarness({
    script: [callNative('n', name, { text: 'hi' }), say('ok')],
    ask: approveAll,
    deps: { tools: createToolRegistry([editTool(preview, name)]) },
  }).run()
}

/** The approval card of a run. */
function cardOf(events: Events) {
  const card = events.find((event) => event.type === 'approval.request')
  if (card?.type !== 'approval.request') throw new Error('no card')
  return card.request
}

type Events = Awaited<ReturnType<typeof runWith>>

/** The first item on the approval card. */
function firstItem(events: Events): { readonly diff?: string | undefined } | undefined {
  const card = events.find((event) => event.type === 'approval.request')
  return card?.type === 'approval.request' ? card.request.items[0] : undefined
}

describe('approval previews', () => {
  it('puts the tool preview on the card item as a diff', async () => {
    const events = await runWith(() => Promise.resolve('--- a\n+++ a\n+hi'))
    expect(firstItem(events)?.diff).toBe('--- a\n+++ a\n+hi')
  })

  it('shows the longest note edit whole', async () => {
    const diff = Array.from({ length: 2_000 }, () => `+${'z'.repeat(48)}`).join('\n')
    const events = await runWith(() => Promise.resolve(diff))
    expect(firstItem(events)?.diff).toBe(diff)
  })

  it('cuts a very long preview and says how many lines are not shown', async () => {
    const diff = Array.from({ length: 10_000 }, () => `+${'z'.repeat(48)}`).join('\n')
    const events = await runWith(() => Promise.resolve(diff))
    const shown = firstItem(events)?.diff ?? ''
    expect(shown.length).toBeLessThanOrEqual(120_000)
    expect(shown).toMatch(/\n… \d+ more lines not shown$/)
  })

  it('still asks when the preview throws, without a diff, and says so', async () => {
    const events = await runWith(() => Promise.reject(new Error('boom')))
    expect(firstItem(events)).not.toHaveProperty('diff')
    expect(cardOf(events).items[0]?.detail).toContain('Preview unavailable')
    expect(resultsOf(events)[0]?.status).toBe('ok')
  })

  it('gives the preview the turn signal', async () => {
    let seen: AbortSignal | undefined
    let abortedWhileRunning: boolean | undefined
    await runWith((_input, signal) => {
      seen = signal
      abortedWhileRunning = signal?.aborted
      return Promise.resolve('+x')
    })
    expect(seen).toBeInstanceOf(AbortSignal)
    expect(abortedWhileRunning).toBe(false)
  })

  it('does not say "unavailable" when the tool simply has nothing to show', async () => {
    const events = await runWith(() => Promise.resolve(undefined))
    expect(cardOf(events).items[0]?.detail).not.toContain('Preview unavailable')
  })

  it('adds no diff when the tool has no preview', async () => {
    const events = await runWith(undefined)
    expect(firstItem(events)).not.toHaveProperty('diff')
  })
})

describe('a preview that hangs', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('is cut off after three seconds: the card shows without a diff and the write still asks', async () => {
    vi.useFakeTimers()
    let seen: AbortSignal | undefined
    const running = runWith((_input, signal) => {
      seen = signal
      return new Promise<string>(() => undefined)
    })
    await vi.advanceTimersByTimeAsync(3_100)
    const events = await running
    expect(firstItem(events)).not.toHaveProperty('diff')
    expect(cardOf(events).items[0]?.detail).toContain('Preview unavailable')
    expect(seen?.aborted).toBe(true)
    expect(events.some((event) => event.type === 'approval.verdict')).toBe(true)
  })
})

describe('card titles', () => {
  it.each([
    ['update_note', 'Edit a note?'],
    ['remember', 'Save to memory?'],
    ['other_tool', 'Allow other_tool?'],
  ])('%s asks "%s"', async (name, title) => {
    const events = await runWith(undefined, name)
    expect(cardOf(events).title).toBe(title)
  })
})

describe('result paths', () => {
  it('forwards the paths a tool found on its result event', async () => {
    const find = defineTool({
      name: 'find_x',
      description: 'Find.',
      inputSchema: z.object({}),
      tier: 'auto',
      sideEffects: 'none',
      run: () => Promise.resolve(toolOk('/a\n/b', { data: { paths: ['/a', '/b'] } })),
    })
    const events = await createHarness({
      script: [callNative('f', 'find_x', {}), say('ok')],
      deps: { tools: createToolRegistry([find]) },
    }).run()
    expect(resultsOf(events)[0]).toMatchObject({ paths: ['/a', '/b'] })
  })
})

describe('result source', () => {
  const searchTool = (data: unknown) =>
    defineTool({
      name: 'web_search',
      description: 'Search.',
      inputSchema: z.object({}),
      tier: 'auto',
      sideEffects: 'none',
      run: () => Promise.resolve(toolOk('1. A', { data })),
    })
  const run = (data: unknown) =>
    createHarness({
      script: [callNative('s', 'web_search', {}), say('ok')],
      deps: { tools: createToolRegistry([searchTool(data)]) },
    }).run()

  it('forwards which source answered a search', async () => {
    expect(resultsOf(await run({ provider: 'tavily-keyless', results: [] }))[0]).toMatchObject({
      source: 'tavily-keyless',
    })
  })

  it('leaves out a source that is missing or not a plain id', async () => {
    expect(resultsOf(await run({ results: [] }))[0]).not.toHaveProperty('source')
    expect(resultsOf(await run({ provider: 'Evil <b>' }))[0]).not.toHaveProperty('source')
  })
})

describe('result links', () => {
  const run = (data: unknown) =>
    createHarness({
      script: [callNative('s', 'web_search', {}), say('ok')],
      deps: {
        tools: createToolRegistry([
          defineTool({
            name: 'web_search',
            description: 'Search.',
            inputSchema: z.object({}),
            tier: 'auto',
            sideEffects: 'none',
            run: () => Promise.resolve(toolOk('1. A', { data })),
          }),
        ]),
      },
    }).run()

  it('forwards the pages a tool found, with titles when it has them', async () => {
    const events = await run({
      links: [{ url: 'https://a.test/x', title: ' A page ' }, { url: 'https://b.test/y' }],
    })
    expect(resultsOf(events)[0]).toMatchObject({
      links: [{ url: 'https://a.test/x', title: 'A page' }, { url: 'https://b.test/y' }],
    })
  })

  it('drops entries that are not a short address, and leaves the key out when none remain', async () => {
    const events = await run({ links: [{ title: 'no url' }, { url: 42 }, 'text', { url: '' }] })
    expect(resultsOf(events)[0]).not.toHaveProperty('links')
    expect(resultsOf(await run({ links: 'nope' }))[0]).not.toHaveProperty('links')
  })
})
