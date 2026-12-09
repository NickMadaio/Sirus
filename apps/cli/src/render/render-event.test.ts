import { type TurnEvent, type TurnEventPayload } from '@sirus/contracts'
import { describe, expect, it } from 'vitest'
import { renderEvent, renderEvents } from './render-event.js'
import { colorEnabled, createStyle } from './style.js'
import { initialRenderState } from './types.js'

const plain = initialRenderState({ color: false, showPrompt: false })
const envelope = { turnId: 'turn_1', seq: 0, ts: '2026-12-09T10:00:00.000Z' }
const ev = (payload: TurnEventPayload): TurnEvent => ({ ...envelope, ...payload })

const stats = {
  steps: 2,
  toolCalls: 1,
  repairs: 0,
  promptTokens: 20,
  evalTokens: 10,
  durationMs: 1500,
}
const result = {
  summary: '17 times 23 is 391.',
  artifactIds: [],
  sources: [],
  assumptions: [],
  couldNotDo: [],
  ending: 'answered' as const,
  stats,
}
const request = {
  id: 'approval_1',
  title: 'Allow 2 actions?',
  summary: 'SIRUS wants to run: write_file, write_file.',
  items: [
    { id: 'c1', label: 'write_file', detail: '{"path":"a.txt"}', risk: 'medium' as const },
    { id: 'c2', label: 'fetch_page', risk: 'high' as const },
  ],
}

describe('renderEvent', () => {
  it('shows the prompt only when asked to (trace replay)', () => {
    const started = ev({
      type: 'turn.started',
      mode: 'chat',
      model: { provider: 'ollama', name: 'm:4b' },
      text: 'hello',
    })
    expect(renderEvent(started, plain).text).toBe('')
    const shown = initialRenderState({ color: false, showPrompt: true })
    expect(renderEvent(started, shown).text).toBe('› hello [ollama/m:4b]\n')
  })

  it('draws plans as a checklist', () => {
    const plan = {
      steps: [
        { id: 's1', title: 'Read it', status: 'done' as const },
        { id: 's2', title: 'Write it', status: 'running' as const, note: 'slowly' },
        { id: 's3', title: 'Skip it', status: 'skipped' as const },
      ],
      risk: 'medium' as const,
      waitsForApproval: true,
    }
    const text = renderEvent(ev({ type: 'plan.proposed', plan }), plain).text
    expect(text).toContain('Plan (risk: medium · waits for your OK)')
    expect(text).toContain('☑ Read it')
    expect(text).toContain('▶ Write it (slowly)')
    expect(text).toContain('– Skip it')
    expect(renderEvent(ev({ type: 'plan.updated', plan }), plain).text).toBe(text)
  })

  it('draws step lines, and says more only when a step fails or is skipped', () => {
    expect(
      renderEvent(ev({ type: 'step.started', stepId: 's1', title: 'Step 1' }), plain).text,
    ).toBe('▸ step 1\n')
    const done = ev({ type: 'step.finished', stepId: 's1', status: 'done', summary: 'ok' })
    expect(renderEvent(done, plain).text).toBe('')
    const failed = ev({ type: 'step.finished', stepId: 's1', status: 'failed', summary: 'boom' })
    expect(renderEvent(failed, plain).text).toBe('  ✗ step failed: boom\n')
    const skipped = ev({ type: 'step.finished', stepId: 's1', status: 'skipped' })
    expect(renderEvent(skipped, plain).text).toBe('  – step skipped\n')
  })

  it('closes a tool card in one line when the result arrives', () => {
    const call = ev({
      type: 'tool.call',
      callId: 'call_1',
      name: 'calculate',
      label: 'calculate 2+2',
      args: { expr: '2+2' },
    })
    const opened = renderEvent(call, plain)
    expect(opened.text).toBe('')
    expect(opened.state.calls.has('call_1')).toBe(true)
    const closed = renderEvent(
      ev({
        type: 'tool.result',
        callId: 'call_1',
        status: 'ok',
        summary: '4',
        untrusted: false,
        durationMs: 3,
      }),
      opened.state,
    )
    expect(closed.text).toBe('⚙ calculate {"expr":"2+2"} → 4 (3 ms)\n')
    expect(closed.state.calls.size).toBe(0)
  })

  it('shows failed, denied and untrusted results, and a result with no call', () => {
    const base = { callId: 'x', untrusted: false, durationMs: 1500, summary: 'nope' }
    const error = ev({ type: 'tool.result', ...base, status: 'error' })
    expect(renderEvent(error, plain).text).toBe('⚙ x → error: nope (1.5 s)\n')
    const denied = ev({ type: 'tool.result', ...base, status: 'denied' })
    expect(renderEvent(denied, plain).text).toContain('→ denied: nope')
    const untrusted = ev({ type: 'tool.result', ...base, status: 'ok', untrusted: true })
    expect(renderEvent(untrusted, plain).text).toContain('[untrusted]')
  })

  it('cuts long arguments short', () => {
    const call = ev({
      type: 'tool.call',
      callId: 'c',
      name: 'echo_note',
      label: 'echo',
      args: { text: 'x'.repeat(200) },
    })
    const closed = renderEvents(
      [
        call,
        ev({
          type: 'tool.result',
          callId: 'c',
          status: 'ok',
          summary: 'x',
          untrusted: false,
          durationMs: 1,
        }),
      ],
      plain,
    )
    expect(closed.text).toContain('…')
    expect(closed.text.length).toBeLessThan(160)
  })

  it('renders progress notes', () => {
    expect(renderEvent(ev({ type: 'progress.note', text: 'Using calculate…' }), plain).text).toBe(
      '  … Using calculate…\n',
    )
  })

  it('prints nothing for streamed words: the answer is printed once, from the final', () => {
    expect(renderEvent(ev({ type: 'answer.delta', text: 'Hel', reset: true }), plain).text).toBe('')
  })

  it('renders a compaction as a dim note', () => {
    const event = ev({
      type: 'context.compacted',
      numCtx: 4096,
      tokensBefore: 2868,
      tokensAfter: 817,
      condensedToolOutputs: 0,
      turnsFrom: 1,
      turnsTo: 54,
    })
    expect(renderEvent(event, plain).text).toBe(
      '  … Context compacted: turns 1–54 summarized (2868 → 817 of 4096 tokens).\n',
    )
  })

  it('renders questions with numbered choices and answers', () => {
    const question = {
      id: 'q1',
      prompt: 'Which file?',
      choices: [
        { id: 'a', label: 'notes.txt', detail: 'newest' },
        { id: 'b', label: 'todo.txt' },
      ],
      freeText: true,
    }
    const text = renderEvent(ev({ type: 'question', question }), plain).text
    expect(text).toContain('? Which file?')
    expect(text).toContain('1. notes.txt - newest')
    expect(text).toContain('2. todo.txt')
    expect(text).toContain('or type an answer')
    const answered = (answer: object) =>
      renderEvent(ev({ type: 'question.answered', answer } as TurnEventPayload), plain).text
    expect(answered({ questionId: 'q1', text: 'other.txt', source: 'user' })).toBe(
      '  → other.txt\n',
    )
    expect(answered({ questionId: 'q1', pickedForMe: true, source: 'user' })).toContain(
      'picked for you',
    )
    expect(answered({ questionId: 'q1', source: 'assumed' })).toContain('assumed')
    expect(answered({ questionId: 'q1', choiceId: 'a', source: 'user' })).toContain('a')
    const freeOnly = { id: 'q2', prompt: 'Name?', freeText: true }
    expect(renderEvent(ev({ type: 'question', question: freeOnly }), plain).text).toBe(
      '? Name?\n  (or type an answer)\n',
    )
  })

  it('draws the approval card and names partial verdicts by item number', () => {
    const card = renderEvent(ev({ type: 'approval.request', request }), plain)
    expect(card.text).toContain('? Allow 2 actions?')
    expect(card.text).toContain('1. write_file [medium risk]')
    expect(card.text).toContain('{"path":"a.txt"}')
    expect(card.text).toContain('2. fetch_page [high risk]')
    const verdict = (decision: string, approved: readonly boolean[]) =>
      renderEvent(
        ev({
          type: 'approval.verdict',
          verdict: {
            requestId: 'approval_1',
            decision,
            itemVerdicts: request.items.map((item, i) => ({
              itemId: item.id,
              approved: approved[i] ?? false,
            })),
            source: 'user',
          },
        } as TurnEventPayload),
        card.state,
      ).text
    expect(verdict('approve_all', [true, true])).toBe('  → approved all\n')
    expect(verdict('deny_all', [false, false])).toBe('  → denied all\n')
    expect(verdict('partial', [false, true])).toBe('  → approved 2 only\n')
  })

  it('renders subtasks, artifacts and paused state', () => {
    const model = { provider: 'ollama', name: 'm' }
    expect(
      renderEvent(ev({ type: 'subtask.started', subtaskId: 'x', title: 'Dig', model }), plain).text,
    ).toBe('  ↳ subtask: Dig\n')
    expect(
      renderEvent(
        ev({ type: 'subtask.finished', subtaskId: 'x', state: 'done', summary: 'found it' }),
        plain,
      ).text,
    ).toBe('  ↲ subtask done: found it\n')
    const artifact = { id: 'a', kind: 'file' as const, title: 'Report', location: 'out/report.md' }
    expect(renderEvent(ev({ type: 'artifact', artifact }), plain).text).toBe(
      '◆ file: Report out/report.md\n',
    )
    const inline = { id: 'a', kind: 'diff' as const, title: 'Patch', content: '+x' }
    expect(renderEvent(ev({ type: 'artifact', artifact: inline }), plain).text).toBe(
      '◆ diff: Patch\n',
    )
    expect(renderEvent(ev({ type: 'turn.state', state: 'paused' }), plain).text).toBe('· paused\n')
    expect(renderEvent(ev({ type: 'turn.state', state: 'working' }), plain).text).toBe('')
    expect(renderEvent(ev({ type: 'turn.state', state: 'done' }), plain).text).toBe('')
  })

  it('renders the answer and a final stats line', () => {
    const text = renderEvent(ev({ type: 'final', result }), plain).text
    expect(text).toBe(
      '17 times 23 is 391.\n· 2 steps · 1 tool call · 0 repairs · 30 tokens · 1.5 s · answered\n',
    )
  })

  it('lists sources, assumptions and what could not be done', () => {
    const rich = {
      ...result,
      sources: [{ n: 1, title: 'Pricing', location: 'https://example.com', kind: 'web' as const }],
      assumptions: ['Monthly billing'],
      couldNotDo: ['Read the PDF'],
    }
    const text = renderEvent(ev({ type: 'final', result: rich }), plain).text
    expect(text).toContain('Sources\n  [1] Pricing https://example.com')
    expect(text).toContain('Assumptions\n  - Monthly billing')
    expect(text).toContain('Could not do\n  - Read the PDF')
  })

  it('does not repeat the failure in "could not do" for a turn that did not answer', () => {
    const failed = { ...result, ending: 'failed' as const, couldNotDo: ['it broke'] }
    const text = renderEvent(ev({ type: 'final', result: failed }), plain).text
    expect(text).not.toContain('Could not do')
    expect(text).toContain('· failed')
  })

  it('renders errors', () => {
    const error = { code: 'timeout' as const, message: 'too slow', retryable: true }
    expect(renderEvent(ev({ type: 'error', error, recoverable: false }), plain).text).toBe(
      '✗ error (timeout): too slow\n',
    )
  })
})

describe('renderEvents', () => {
  it('renders a list in order and threads the state through', () => {
    const events = [
      ev({ type: 'step.started', stepId: 's', title: 'Step 1' }),
      ev({ type: 'tool.call', callId: 'c', name: 'echo_note', label: 'e', args: { text: 'hi' } }),
      ev({
        type: 'tool.result',
        callId: 'c',
        status: 'ok',
        summary: 'hi',
        untrusted: false,
        durationMs: 1,
      }),
      ev({ type: 'final', result }),
    ]
    const out = renderEvents(events, plain)
    expect(out.text.split('\n')[0]).toBe('▸ step 1')
    expect(out.text).toContain('⚙ echo_note {"text":"hi"} → hi')
  })
})

describe('colour', () => {
  it('adds ANSI codes only when colour is on', () => {
    const coloured = initialRenderState({ color: true, showPrompt: false })
    const text = renderEvent(
      ev({ type: 'step.started', stepId: 's', title: 'Step 1' }),
      coloured,
    ).text
    expect(text).toContain('\u001B[36m')
    expect(
      renderEvent(ev({ type: 'step.started', stepId: 's', title: 'Step 1' }), plain).text,
    ).not.toContain('\u001B')
  })

  it('wraps every style in its own reset', () => {
    const style = createStyle(true)
    expect(style.bold('x')).toBe('\u001B[1mx\u001B[22m')
    expect(style.red('x')).toBe('\u001B[31mx\u001B[39m')
    expect(createStyle(false).red('x')).toBe('x')
  })

  it('turns colour off for --no-color, NO_COLOR and non-terminals', () => {
    const on = { noColorFlag: false, vars: {}, isTty: true }
    expect(colorEnabled(on)).toBe(true)
    expect(colorEnabled({ ...on, noColorFlag: true })).toBe(false)
    expect(colorEnabled({ ...on, vars: { NO_COLOR: '1' } })).toBe(false)
    expect(colorEnabled({ ...on, vars: { NO_COLOR: '' } })).toBe(true)
    expect(colorEnabled({ ...on, isTty: false })).toBe(false)
  })
})
