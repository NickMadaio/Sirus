import { createToolRegistry, defineTool, toolOk, type ToolDefinition } from '@sirus/contracts'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { callNative, say } from './fake-provider.testing.js'
import { approveAll, createHarness, resultsOf } from './harness.testing.js'

function editTool(preview: ToolDefinition['preview']): ToolDefinition {
  return defineTool({
    name: 'edit_note',
    description: 'Edit a note.',
    inputSchema: z.object({ text: z.string() }),
    tier: 'confirm',
    sideEffects: 'local',
    ...(preview === undefined ? {} : { preview: preview }),
    run: () => Promise.resolve(toolOk('done')),
  })
}

function runWith(preview: ToolDefinition['preview']) {
  return createHarness({
    script: [callNative('n', 'edit_note', { text: 'hi' }), say('ok')],
    ask: approveAll,
    deps: { tools: createToolRegistry([editTool(preview)]) },
  }).run()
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

  it('cuts a very long preview', async () => {
    const events = await runWith(() => Promise.resolve('x'.repeat(20_000)))
    expect(firstItem(events)?.diff?.length).toBeLessThan(8100)
  })

  it('still asks when the preview throws, without a diff', async () => {
    const events = await runWith(() => Promise.reject(new Error('boom')))
    expect(firstItem(events)).not.toHaveProperty('diff')
    expect(resultsOf(events)[0]?.status).toBe('ok')
  })

  it('adds no diff when the tool has no preview', async () => {
    const events = await runWith(undefined)
    expect(firstItem(events)).not.toHaveProperty('diff')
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
