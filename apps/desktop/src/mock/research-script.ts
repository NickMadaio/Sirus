import type { TurnEventPayload } from '@sirus/contracts'
import {
  callId,
  modelRef,
  streamAnswer,
  type AskReply,
  type Script,
  type ScriptContext,
} from './script-kit.js'

const STEPS = [
  { id: 's1', title: 'Search the web for strong sources' },
  { id: 's2', title: 'Read the most promising pages' },
  { id: 's3', title: 'Cross-check the figures' },
  { id: 's4', title: 'Save notes to the workspace' },
  { id: 's5', title: 'Write the summary' },
] as const

type Status = 'pending' | 'running' | 'done' | 'failed' | 'skipped'

function plan(statuses: readonly Status[]): TurnEventPayload {
  return {
    type: 'plan.updated',
    plan: {
      risk: 'medium',
      waitsForApproval: false,
      steps: STEPS.map((step, i) => ({ ...step, status: statuses[i] ?? 'pending' })),
    },
  }
}

function approvalCard(ask: string): TurnEventPayload {
  return {
    type: 'approval.request',
    request: {
      id: ask,
      title: 'Save research notes',
      summary: 'SIRUS wants to add files to your workspace.',
      options: ['once', 'chat'],
      items: [
        {
          id: 'i1',
          label: 'Write notes/embedding-models.md',
          detail: 'New file, about 3 KB',
          risk: 'low',
        },
        {
          id: 'i2',
          label: 'Write notes/sources.json',
          detail: 'New file, about 1 KB',
          risk: 'low',
        },
        {
          id: 'i3',
          label: 'Create the folder notes/',
          detail: 'Inside the workspace root',
          risk: 'medium',
        },
      ],
    },
  }
}

function approvedFrom(reply: AskReply): readonly string[] {
  if (reply.kind !== 'approval') return []
  if (reply.approvedIds === 'all') return ['i1', 'i2', 'i3']
  if (reply.approvedIds === 'none') return []
  return reply.approvedIds
}

function verdict(ask: string, approved: readonly string[], note?: string): TurnEventPayload {
  const all = approved.length === 3
  return {
    type: 'approval.verdict',
    verdict: {
      requestId: ask,
      decision: all ? 'approve_all' : approved.length === 0 ? 'deny_all' : 'partial',
      itemVerdicts: ['i1', 'i2', 'i3'].map((itemId) => ({
        itemId,
        approved: approved.includes(itemId),
      })),
      scope: 'once',
      source: 'user',
      ...(note === undefined || note === '' ? {} : { note }),
    },
  }
}

async function* search(ctx: ScriptContext): AsyncGenerator<TurnEventPayload> {
  yield { type: 'step.started', stepId: 's1', title: STEPS[0].title }
  yield {
    type: 'progress.note',
    text: 'Searching for local embedding model benchmarks',
    stepId: 's1',
  }
  await ctx.pause(700)
  yield {
    type: 'tool.call',
    callId: callId(ctx.turnId, 1),
    name: 'web_search',
    label: 'Search the web',
    args: { query: 'local embedding models benchmark 2026', engines: ['searxng', 'ddgs'] },
    reason: 'Find recent comparisons',
    stepId: 's1',
  }
  await ctx.pause(1100)
  yield {
    type: 'tool.result',
    callId: callId(ctx.turnId, 1),
    status: 'ok',
    summary: '9 results from Tavily',
    source: 'tavily-keyless',
    untrusted: true,
    durationMs: 1180,
  }
  yield { type: 'step.finished', stepId: 's1', status: 'done' }
}

async function* read(ctx: ScriptContext): AsyncGenerator<TurnEventPayload> {
  yield { type: 'step.started', stepId: 's2', title: STEPS[1].title }
  yield plan(['done', 'running', 'pending', 'pending', 'pending'])
  const pages = [
    ['arxiv.org', 'ok', 'Read 4,200 words and converted them to Markdown', 1320],
    ['blog.example.org', 'error', 'The page blocked automated readers', 640],
    ['docs.example.dev', 'ok', 'Read 2,850 words and converted them to Markdown', 910],
  ] as const
  for (const [index, [host, status, summary, durationMs]] of pages.entries()) {
    yield { type: 'progress.note', text: `Reading ${host}`, stepId: 's2' }
    const id = callId(ctx.turnId, index + 2)
    yield {
      type: 'tool.call',
      callId: id,
      name: 'web_read',
      label: `Read ${host}`,
      args: { url: `https://${host}/embeddings` },
      stepId: 's2',
    }
    await ctx.pause(durationMs)
    yield {
      type: 'tool.result',
      callId: id,
      status,
      summary,
      untrusted: true,
      durationMs,
      ...(status === 'error' ? { error: { code: 'tool_failed' as const, message: summary } } : {}),
    }
  }
  yield { type: 'step.finished', stepId: 's2', status: 'done', summary: 'Two of three pages read' }
}

async function* crossCheck(ctx: ScriptContext): AsyncGenerator<TurnEventPayload> {
  yield { type: 'step.started', stepId: 's3', title: STEPS[2].title }
  yield { type: 'progress.note', text: 'Comparing the reported figures', stepId: 's3' }
  yield {
    type: 'subtask.started',
    subtaskId: 'sub_1',
    title: 'Check benchmark numbers against each report',
    model: modelRef('large-reviewer'),
    stepId: 's3',
  }
  await ctx.pause(1500)
  yield {
    type: 'subtask.finished',
    subtaskId: 'sub_1',
    state: 'done',
    summary: 'The two sources agree within 2 points on retrieval accuracy.',
  }
  yield { type: 'step.finished', stepId: 's3', status: 'done' }
}

async function* save(ctx: ScriptContext): AsyncGenerator<TurnEventPayload> {
  yield { type: 'step.started', stepId: 's4', title: STEPS[3].title }
  yield plan(['done', 'done', 'done', 'running', 'pending'])
  yield { type: 'turn.state', state: 'waiting_approval' }
  yield approvalCard('ask_1')
  const reply = await ctx.awaitAnswer()
  const approved = approvedFrom(reply)
  yield verdict('ask_1', approved, reply.kind === 'approval' ? reply.text : undefined)
  yield { type: 'turn.state', state: 'working' }
  if (approved.length === 0) {
    yield { type: 'progress.note', text: 'Skipped saving notes, as asked', stepId: 's4' }
    yield { type: 'step.finished', stepId: 's4', status: 'skipped' }
    return
  }
  const id = callId(ctx.turnId, 5)
  yield {
    type: 'tool.call',
    callId: id,
    name: 'write_file',
    label: 'Write notes/embedding-models.md',
    args: { path: 'notes/embedding-models.md', bytes: 3072 },
    stepId: 's4',
  }
  await ctx.pause(400)
  yield {
    type: 'tool.result',
    callId: id,
    status: 'ok',
    summary: 'Wrote 3 KB (undo available)',
    untrusted: false,
    durationMs: 38,
  }
  yield {
    type: 'artifact',
    artifact: {
      id: 'art_1',
      kind: 'file',
      title: 'embedding-models.md',
      location: 'notes/embedding-models.md',
      stepId: 's4',
    },
  }
  yield { type: 'step.finished', stepId: 's4', status: 'done' }
}

const RESEARCH_SUMMARY = [
  '## Short answer',
  '',
  'For a laptop-class setup, **small multilingual encoders** give the best accuracy per megabyte [1][2]. A mid-size model adds about 3 points of retrieval accuracy at roughly four times the memory [1].',
  '',
  '- Use a 300M-parameter encoder for notes and short documents.',
  '- Move to a larger model only when recall on long documents matters [3].',
  '- Keep the index and the model on the same disk for faster cold starts.',
  '',
  'The `sources.json` file lists every page that was read.',
].join('\n')

export const researchScript: Script = async function* (ctx) {
  yield {
    type: 'turn.started',
    mode: 'work',
    model: modelRef(ctx.model),
    text: ctx.text,
    projectId: ctx.projectId,
  }
  yield { type: 'turn.state', state: 'working' }
  // The orchestrator decided: the chip at the top of the turn shows who, where and how sure.
  yield {
    type: 'progress.note',
    text: `Routed by tev1:0.8b → research on ${ctx.model} (82%)`,
    routing: true,
    route: {
      by: 'decision',
      decider: 'tev1:0.8b',
      skill: 'research',
      role: 'standard',
      model: ctx.model,
      confidence: 0.82,
    },
  }
  yield {
    type: 'plan.proposed',
    plan: {
      risk: 'medium',
      waitsForApproval: false,
      steps: STEPS.map((s, i) => ({ ...s, status: i === 0 ? 'running' : 'pending' })),
    },
  }
  yield* search(ctx)
  yield* read(ctx)
  yield* crossCheck(ctx)
  yield* save(ctx)
  yield { type: 'step.started', stepId: 's5', title: STEPS[4].title }
  yield { type: 'progress.note', text: 'Writing the summary', stepId: 's5' }
  await ctx.pause(600)
  yield { type: 'step.finished', stepId: 's5', status: 'done' }
  yield* streamAnswer(ctx, RESEARCH_SUMMARY)
  yield {
    type: 'final',
    result: {
      summary: RESEARCH_SUMMARY,
      artifactIds: ['art_1'],
      sources: [
        {
          n: 1,
          title: 'A benchmark of open embedding models',
          location: 'https://arxiv.org/abs/0000.00000',
          kind: 'web',
        },
        {
          n: 2,
          title: 'Choosing an embedding model',
          location: 'https://docs.example.dev/embeddings',
          kind: 'web',
        },
        {
          n: 3,
          title: 'Long-document retrieval notes',
          location: 'https://arxiv.org/abs/0000.00001',
          kind: 'web',
        },
      ],
      assumptions: ['You want models that run fully offline.'],
      couldNotDo: ['One page blocked automated readers, so it was skipped.'],
      ending: 'answered',
      stats: {
        steps: 5,
        toolCalls: 5,
        repairs: 0,
        promptTokens: 18400,
        evalTokens: 2310,
        durationMs: 41800,
      },
    },
  }
  yield { type: 'turn.state', state: 'done' }
}
