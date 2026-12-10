import type { TurnEventPayload } from '@sirus/contracts'
import { runCall, opening, closing } from './awareness-script.js'
import { streamAnswer, type Script, type ScriptContext } from './script-kit.js'

const NOTE_DIFF = [
  '--- a/Projects/Export Tool.md',
  '+++ b/Projects/Export Tool.md',
  ' ## Status',
  ' ',
  '-Waiting on the design review.',
  '+Design approved. Building the CSV export next.',
  ' ',
  '...',
  ' ## Next',
].join('\n')

function noteCard(): TurnEventPayload {
  return {
    type: 'approval.request',
    request: {
      id: 'ask_note',
      title: 'Edit a note?',
      summary: 'SIRUS wants to run: update_note.',
      items: [
        {
          id: 'i1',
          label: 'update_note',
          detail: 'Replace the Status section of Projects/Export Tool.md',
          diff: NOTE_DIFF,
          risk: 'medium',
        },
      ],
      // `update_note` asks in every mode but "Don't ask".
      runsIn: ['auto'],
    },
  }
}

const NOTE_CALL = {
  n: 3,
  name: 'update_note',
  label: 'Updating Projects/Export Tool.md',
  args: { path: 'Projects/Export Tool.md', section: 'Status' },
  summary: 'Updated Projects/Export Tool.md.',
  ms: 300,
} as const

async function* editNote(ctx: ScriptContext): AsyncGenerator<TurnEventPayload, void> {
  if (ctx.permissionMode === 'auto') {
    yield* runCall(ctx, NOTE_CALL)
    return
  }
  yield { type: 'turn.state', state: 'waiting_approval' }
  yield noteCard()
  const reply = await ctx.awaitAnswer()
  const approved = reply.kind === 'approval' && reply.approvedIds !== 'none'
  yield {
    type: 'approval.verdict',
    verdict: {
      requestId: 'ask_note',
      decision: approved ? 'approve_all' : 'deny_all',
      itemVerdicts: [{ itemId: 'i1', approved }],
      scope: 'once',
      source: 'user',
    },
  }
  yield { type: 'turn.state', state: 'working' }
  if (!approved) return
  yield* runCall(ctx, NOTE_CALL)
}

const SUMMARY = 'Done. I noted that you prefer short answers, and moved the export project on.'

/** A chat turn that searches memory, edits a note after approval, and remembers a fact. */
export const memoryScript: Script = async function* (ctx) {
  yield* opening(ctx)
  yield* runCall(ctx, {
    n: 1,
    name: 'recall',
    label: 'Searching your notes for export tool',
    args: { query: 'export tool' },
    summary: '1. Projects/Export Tool.md (Export Tool)',
    ms: 380,
    untrusted: true,
  })
  yield* runCall(ctx, {
    n: 2,
    name: 'remember',
    label: 'Saving a note',
    args: { fact: 'Prefers short answers' },
    summary: 'Remembered in Agents/Facts.md.',
    ms: 260,
  })
  yield* editNote(ctx)
  yield* streamAnswer(ctx, SUMMARY)
  yield* closing(SUMMARY, 3)
}
