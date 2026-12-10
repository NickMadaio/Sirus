import type { TurnEventPayload } from '@sirus/contracts'
import { callId, modelRef, streamAnswer, type Script, type ScriptContext } from './script-kit.js'

const STEPS = [
  { id: 's1', title: 'Read the failing test' },
  { id: 's2', title: 'Find the cause' },
  { id: 's3', title: 'Fix it' },
  { id: 's4', title: 'Run the tests' },
] as const

const DIFF = [
  '--- a/src/retry.ts',
  '+++ b/src/retry.ts',
  '@@ -12,7 +12,7 @@ export async function retry<T>(work: () => Promise<T>) {',
  '   for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {',
  '     try {',
  '       return await work()',
  '     } catch (error) {',
  '-      await sleep(BASE_DELAY * attempt)',
  '+      await sleep(BASE_DELAY * 2 ** attempt)',
  '     }',
  '   }',
].join('\n')

interface Call {
  readonly n: number
  readonly name: string
  readonly label: string
  readonly args: Record<string, unknown>
  readonly stepId: string
  readonly summary: string
  readonly ms: number
  readonly failed?: string
}

async function* run(ctx: ScriptContext, call: Call): AsyncGenerator<TurnEventPayload> {
  const id = callId(ctx.turnId, call.n)
  yield {
    type: 'tool.call',
    callId: id,
    name: call.name,
    label: call.label,
    args: call.args,
    stepId: call.stepId,
  }
  await ctx.pause(call.ms)
  yield {
    type: 'tool.result',
    callId: id,
    status: call.failed === undefined ? 'ok' : 'error',
    summary: call.summary,
    untrusted: false,
    durationMs: call.ms,
    ...(call.failed === undefined
      ? {}
      : { error: { code: 'tool_failed' as const, message: call.failed } }),
  }
}

const CALLS = {
  c1: {
    n: 1,
    name: 'read_file',
    label: 'Read src/retry.test.ts',
    args: { path: 'src/retry.test.ts' },
    stepId: 's1',
    summary: '64 lines',
    ms: 120,
  },
  c2: {
    n: 2,
    name: 'read_file',
    label: 'Read src/retry.ts',
    args: { path: 'src/retry.ts' },
    stepId: 's2',
    summary: '31 lines',
    ms: 90,
  },
  c3: {
    n: 3,
    name: 'edit_file',
    label: 'Edit src/retry.ts',
    args: { path: 'src/retry.ts', replace: 'BASE_DELAY * attempt' },
    stepId: 's3',
    summary: 'Changed 1 line (undo available)',
    ms: 160,
  },
  c4: {
    n: 4,
    name: 'run_command',
    label: 'Run the retry tests',
    args: { command: 'pnpm vitest run src/retry.test.ts' },
    stepId: 's4',
    summary: '6 passed in 1.4 s',
    ms: 2300,
  },
} as const satisfies Record<string, Call>

const CODE_SUMMARY =
  'Fixed the flaky retry test. The back-off grew **linearly** instead of doubling, so the third attempt fired too early. `retry()` now waits `BASE_DELAY * 2 ** attempt`, and all 6 tests pass.'

export const codeScript: Script = async function* (ctx) {
  yield {
    type: 'turn.started',
    mode: 'work',
    model: modelRef(ctx.model),
    text: ctx.text,
    projectId: ctx.projectId,
  }
  yield { type: 'turn.state', state: 'working' }
  // The orchestrator was not sure in time: the rules decided, and the chip says why on hover.
  yield {
    type: 'progress.note',
    text: 'Rules picked code (orchestrator: warming up)',
    routing: true,
    route: {
      by: 'rules',
      skill: 'code',
      model: ctx.model,
      reason: 'orchestrator: warming up',
    },
  }
  yield {
    type: 'plan.proposed',
    plan: {
      risk: 'low',
      waitsForApproval: false,
      steps: STEPS.map((s, i) => ({ ...s, status: i === 0 ? 'running' : 'pending' })),
    },
  }
  yield { type: 'step.started', stepId: 's1', title: STEPS[0].title }
  yield* run(ctx, CALLS.c1)
  yield { type: 'step.finished', stepId: 's1', status: 'done' }
  yield { type: 'step.started', stepId: 's2', title: STEPS[1].title }
  yield {
    type: 'progress.note',
    text: 'The test fails on the third attempt, so the delay is the suspect',
    stepId: 's2',
  }
  yield* run(ctx, CALLS.c2)
  yield {
    type: 'step.finished',
    stepId: 's2',
    status: 'done',
    summary: 'The delay grows linearly, not exponentially',
  }
  yield { type: 'step.started', stepId: 's3', title: STEPS[2].title }
  yield* run(ctx, CALLS.c3)
  yield {
    type: 'artifact',
    artifact: { id: 'art_1', kind: 'diff', title: 'src/retry.ts', content: DIFF, stepId: 's3' },
  }
  yield { type: 'step.finished', stepId: 's3', status: 'done' }
  yield { type: 'step.started', stepId: 's4', title: STEPS[3].title }
  yield* run(ctx, {
    ...CALLS.c4,
    n: 4,
    summary: '1 failed, 5 passed',
    failed: 'Test "backs off" timed out',
    ms: 1800,
  })
  yield {
    type: 'progress.note',
    text: 'One test needs a fake timer; fixing the test setup',
    stepId: 's4',
  }
  yield* run(ctx, { ...CALLS.c4, n: 5 })
  yield { type: 'step.finished', stepId: 's4', status: 'done' }
  yield* streamAnswer(ctx, CODE_SUMMARY)
  yield {
    type: 'final',
    result: {
      summary: CODE_SUMMARY,
      artifactIds: ['art_1'],
      sources: [{ n: 1, title: 'src/retry.ts#L16', location: 'src/retry.ts#L16', kind: 'file' }],
      assumptions: [],
      couldNotDo: [],
      ending: 'answered',
      stats: {
        steps: 4,
        toolCalls: 5,
        repairs: 1,
        promptTokens: 9200,
        evalTokens: 880,
        durationMs: 14200,
      },
    },
  }
  yield { type: 'turn.state', state: 'done' }
}
