import { compactionNote, type TurnEvent, type TurnEventOf } from '@sirus/contracts'
import { renderApprovalCard, renderPlan, renderQuestion } from './cards.js'
import { renderFinal } from './final.js'
import { compactArgs, formatDuration } from './format.js'
import type { RenderState, Rendered } from './types.js'

type Handler<Type extends TurnEvent['type']> = (
  event: TurnEventOf<Type>,
  state: RenderState,
) => Rendered

const same = (state: RenderState): Rendered => ({ text: '', state })
const line = (text: string, state: RenderState): Rendered => ({ text: `${text}\n`, state })

const started: Handler<'turn.started'> = (event, state) =>
  state.showPrompt
    ? line(
        `${state.style.bold('›')} ${event.text} ${state.style.dim(`[${event.model.provider}/${event.model.name}]`)}`,
        state,
      )
    : same(state)

const stepStarted: Handler<'step.started'> = (event, state) =>
  line(state.style.cyan(`▸ ${event.title.toLowerCase()}`), state)

const stepFinished: Handler<'step.finished'> = (event, state) => {
  if (event.status === 'done') return same(state)
  const mark = event.status === 'failed' ? state.style.red('✗') : state.style.dim('–')
  const why = event.summary === undefined ? '' : `: ${event.summary}`
  return line(`  ${mark} step ${event.status}${why}`, state)
}

const toolCall: Handler<'tool.call'> = (event, state) => ({
  text: '',
  state: {
    ...state,
    calls: new Map([...state.calls, [event.callId, { name: event.name, args: event.args }]]),
  },
})

function outcomeText(event: TurnEventOf<'tool.result'>, state: RenderState): string {
  const { style } = state
  if (event.status === 'ok') return style.green(event.summary)
  if (event.status === 'error') return style.red(`error: ${event.summary}`)
  return style.yellow(`${event.status}: ${event.summary}`)
}

const toolResult: Handler<'tool.result'> = (event, state) => {
  const call = state.calls.get(event.callId)
  const calls = new Map(state.calls)
  calls.delete(event.callId)
  const head = call === undefined ? event.callId : `${call.name} ${compactArgs(call.args)}`
  const untrusted = event.untrusted ? state.style.dim(' [untrusted]') : ''
  const took = state.style.dim(` (${formatDuration(event.durationMs)})`)
  return line(
    `${state.style.cyan('⚙')} ${head} → ${outcomeText(event, state)}${untrusted}${took}`,
    {
      ...state,
      calls,
    },
  )
}

const verdictText = (event: TurnEventOf<'approval.verdict'>, state: RenderState): string => {
  const { verdict } = event
  if (verdict.decision === 'approve_all') return state.style.green('approved all')
  if (verdict.decision === 'deny_all') return state.style.red('denied all')
  const ids = new Set(verdict.itemVerdicts.filter((item) => item.approved).map((i) => i.itemId))
  const numbers = (state.approval?.items ?? []).flatMap((item, index) =>
    ids.has(item.id) ? [String(index + 1)] : [],
  )
  return state.style.yellow(`approved ${numbers.join(', ')} only`)
}

const answerText = (event: TurnEventOf<'question.answered'>): string => {
  const { answer } = event
  if (answer.source === 'assumed') return 'assumed an answer'
  if (answer.pickedForMe === true) return 'picked for you'
  return answer.text ?? answer.choiceId ?? 'answered'
}

const HANDLERS: { readonly [Type in TurnEvent['type']]: Handler<Type> } = {
  'turn.started': started,
  'plan.proposed': (event, state) => ({ text: renderPlan(event.plan, state.style), state }),
  'plan.updated': (event, state) => ({ text: renderPlan(event.plan, state.style), state }),
  'step.started': stepStarted,
  'step.finished': stepFinished,
  'tool.call': toolCall,
  'tool.result': toolResult,
  'progress.note': (event, state) => line(state.style.dim(`  … ${event.text}`), state),
  // The terminal prints the answer once, from `final`; the words as they are written are for windows.
  'answer.delta': (_event, state) => same(state),
  'context.compacted': (event, state) =>
    line(state.style.dim(`  … ${compactionNote(event)}`), state),
  question: (event, state) => ({ text: renderQuestion(event.question, state.style), state }),
  'question.answered': (event, state) =>
    line(`  ${state.style.green('→')} ${answerText(event)}`, state),
  'approval.request': (event, state) => ({
    text: renderApprovalCard(event.request, state.style),
    state: { ...state, approval: event.request },
  }),
  'approval.verdict': (event, state) =>
    line(`  ${state.style.green('→')} ${verdictText(event, state)}`, state),
  'subtask.started': (event, state) => line(state.style.cyan(`  ↳ subtask: ${event.title}`), state),
  'subtask.finished': (event, state) =>
    line(state.style.dim(`  ↲ subtask ${event.state}: ${event.summary}`), state),
  artifact: (event, state) => {
    const { artifact } = event
    const where = artifact.location === undefined ? '' : ` ${state.style.dim(artifact.location)}`
    return line(`${state.style.cyan('◆')} ${artifact.kind}: ${artifact.title}${where}`, state)
  },
  'turn.state': (event, state) =>
    event.state === 'paused' ? line(state.style.dim('· paused'), state) : same(state),
  final: (event, state) => ({ text: renderFinal(event, state.style), state }),
  error: (event, state) =>
    line(
      `${state.style.red('✗')} ${state.style.red(`error (${event.error.code}): ${event.error.message}`)}`,
      state,
    ),
}

/**
 * Turn one event into terminal text and the state to carry forward. Pure:
 * the live chat and trace replay both go through here, so they cannot differ.
 */
export function renderEvent(event: TurnEvent, state: RenderState): Rendered {
  const handler = HANDLERS[event.type] as Handler<typeof event.type>
  return handler(event, state)
}

export interface RenderedAll {
  readonly text: string
  readonly state: RenderState
}

/** Render a whole list of events, in order. */
export function renderEvents(events: readonly TurnEvent[], initial: RenderState): RenderedAll {
  return events.reduce<RenderedAll>(
    (acc, event) => {
      const next = renderEvent(event, acc.state)
      return { text: acc.text + next.text, state: next.state }
    },
    { text: '', state: initial },
  )
}
