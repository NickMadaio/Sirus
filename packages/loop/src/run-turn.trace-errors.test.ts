import { createToolRegistry, defineTool, toolError, toolOk } from '@sirus/contracts'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { callNative, say } from './fake-provider.testing.js'
import { createHarness } from './harness.testing.js'

const failing = (message: string) =>
  defineTool({
    name: 'flaky',
    description: 'Fails with a message.',
    inputSchema: z.object({}),
    tier: 'auto',
    sideEffects: 'none',
    run: () => Promise.resolve(toolError('tool_failed', message)),
  })

async function resultRecord(tool: ReturnType<typeof failing>) {
  const harness = createHarness({
    script: [callNative('a', 'flaky', {}), say('done')],
    deps: { tools: createToolRegistry([tool]) },
  })
  await harness.run()
  return harness.trace.records().find((record) => record.kind === 'tool.result')
}

describe('the trace of a failed tool call', () => {
  it('keeps the error message, so a failure can be diagnosed', async () => {
    const record = await resultRecord(failing('The helper is not trusted for Accessibility.'))
    expect(record?.data).toMatchObject({
      ok: false,
      error: 'The helper is not trusted for Accessibility.',
    })
  })

  it('truncates a long message', async () => {
    const record = await resultRecord(failing('x'.repeat(5000)))
    expect(String((record?.data as { error: string }).error).length).toBeLessThan(600)
  })

  it('writes no error for a call that worked', async () => {
    const ok = defineTool({
      name: 'flaky',
      description: 'Works.',
      inputSchema: z.object({}),
      tier: 'auto',
      sideEffects: 'none',
      run: () => Promise.resolve(toolOk('fine')),
    })
    const record = await resultRecord(ok as never)
    expect(record?.data).not.toHaveProperty('error')
  })
})
