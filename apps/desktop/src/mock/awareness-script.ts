import type { TurnEventPayload } from '@sirus/contracts'
import { callId, modelRef, streamAnswer, type Script, type ScriptContext } from './script-kit.js'

interface Call {
  readonly n: number
  readonly name: string
  readonly label: string
  readonly args: Record<string, unknown>
  readonly summary: string
  readonly ms: number
  readonly paths?: readonly string[]
  readonly untrusted?: boolean
  /** Which search source answered (a `web_search` result). */
  readonly source?: string
}

export const FOUND_PATHS = [
  '/Users/sam/Documents/Budget 2026.xlsx',
  '/Users/sam/Documents/Taxes/budget-notes.md',
  '/Users/sam/Desktop/old budget.numbers',
] as const

export async function* runCall(
  ctx: ScriptContext,
  call: Call,
): AsyncGenerator<TurnEventPayload, void> {
  const id = callId(ctx.turnId, call.n)
  yield { type: 'tool.call', callId: id, name: call.name, label: call.label, args: call.args }
  await ctx.pause(call.ms)
  yield {
    type: 'tool.result',
    callId: id,
    status: 'ok',
    summary: call.summary,
    untrusted: call.untrusted ?? false,
    durationMs: call.ms,
    ...(call.paths === undefined ? {} : { paths: call.paths }),
    ...(call.source === undefined ? {} : { source: call.source }),
  }
}

export function* opening(ctx: ScriptContext): Generator<TurnEventPayload, void> {
  yield {
    type: 'turn.started',
    mode: 'chat',
    model: modelRef(ctx.model),
    text: ctx.text,
    projectId: ctx.projectId,
    ...(ctx.userSkill === undefined ? {} : { userSkill: ctx.userSkill }),
  }
  yield { type: 'turn.state', state: 'working' }
}

export function* closing(summary: string, toolCalls: number): Generator<TurnEventPayload, void> {
  yield {
    type: 'final',
    result: {
      summary,
      artifactIds: [],
      sources: [],
      assumptions: [],
      couldNotDo: [],
      ending: 'answered',
      stats: {
        steps: toolCalls,
        toolCalls,
        repairs: 0,
        promptTokens: 2100,
        evalTokens: 160,
        durationMs: 4200,
      },
    },
  }
  yield { type: 'turn.state', state: 'done' }
}

const SUMMARY = [
  'Your Mac looks healthy: plenty of battery, and the disk has room to spare.',
  '',
  'I found three files with "budget" in the name. The newest is **Budget 2026.xlsx** in Documents.',
].join('\n')

/** A chat turn that checks the Mac and searches for files, to show the awareness cards. */
export const awarenessScript: Script = async function* (ctx) {
  yield* opening(ctx)
  yield* runCall(ctx, {
    n: 1,
    name: 'system_status',
    label: 'Checking the system',
    args: {},
    summary: 'Battery 82%, on battery power. Disk: 214 GB free of 460 GB.',
    ms: 420,
  })
  yield* runCall(ctx, {
    n: 2,
    name: 'find_files',
    label: 'Finding files for budget',
    args: { query: 'budget' },
    summary: FOUND_PATHS[0],
    ms: 650,
    paths: FOUND_PATHS,
    untrusted: true,
  })
  yield* streamAnswer(ctx, SUMMARY)
  yield* closing(SUMMARY, 2)
}
