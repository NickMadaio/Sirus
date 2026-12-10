import type { Plan, TurnEvent } from '@sirus/contracts'
import type { TimelineItem, ToolCardView, TurnView } from './turn-view.js'

const TERMINAL: ReadonlySet<string> = new Set(['done', 'failed', 'cancelled'])

/** Build the first view from `turn.started`. */
function openTurn(event: Extract<TurnEvent, { type: 'turn.started' }>): TurnView {
  return {
    turnId: event.turnId,
    seq: event.seq,
    prompt: event.text,
    ...(event.userSkill === undefined ? {} : { userSkill: event.userSkill }),
    mode: event.mode,
    ...(event.permissionMode === undefined ? {} : { permissionMode: event.permissionMode }),
    model: event.model.name,
    startedAt: event.ts,
    state: 'working',
    plan: null,
    activeStepId: null,
    timeline: [],
    pending: null,
    draft: '',
    answer: null,
    sources: [],
    assumptions: [],
    couldNotDo: [],
    ending: null,
    stats: null,
    error: null,
  }
}

function withStep(
  plan: Plan | null,
  stepId: string,
  status: Plan['steps'][number]['status'],
): Plan | null {
  if (plan === null) return null
  return {
    ...plan,
    steps: plan.steps.map((step) => (step.id === stepId ? { ...step, status } : step)),
  }
}

function updateTool(
  timeline: readonly TimelineItem[],
  callId: string,
  patch: (card: ToolCardView) => ToolCardView,
): readonly TimelineItem[] {
  return timeline.map((item) =>
    item.kind === 'tool' && item.callId === callId ? patch(item) : item,
  )
}

function updateSubtask(
  timeline: readonly TimelineItem[],
  subtaskId: string,
  patch: (item: Extract<TimelineItem, { kind: 'subtask' }>) => TimelineItem,
): readonly TimelineItem[] {
  return timeline.map((item) =>
    item.kind === 'subtask' && item.subtaskId === subtaskId ? patch(item) : item,
  )
}

function applyEvent(view: TurnView, event: TurnEvent): TurnView {
  switch (event.type) {
    case 'turn.started':
      return view
    case 'plan.proposed':
    case 'plan.updated':
      return { ...view, plan: event.plan }
    case 'step.started':
      return {
        ...view,
        activeStepId: event.stepId,
        plan: withStep(view.plan, event.stepId, 'running'),
      }
    case 'step.finished':
      return {
        ...view,
        activeStepId: view.activeStepId === event.stepId ? null : view.activeStepId,
        plan: withStep(view.plan, event.stepId, event.status),
      }
    case 'answer.delta':
      return { ...view, draft: event.reset === true ? event.text : view.draft + event.text }
    case 'tool.call':
      return {
        ...view,
        // Words written before a tool call were not the answer.
        draft: '',
        timeline: [
          ...view.timeline,
          {
            kind: 'tool',
            callId: event.callId,
            name: event.name,
            label: event.label,
            args: event.args,
            status: 'running',
            ...(event.reason === undefined ? {} : { reason: event.reason }),
            ...(event.stepId === undefined ? {} : { stepId: event.stepId }),
          },
        ],
      }
    case 'tool.result':
      return {
        ...view,
        timeline: updateTool(view.timeline, event.callId, (card) => ({
          ...card,
          status: event.status,
          summary: event.summary,
          ...(event.paths === undefined ? {} : { paths: event.paths }),
          ...(event.source === undefined ? {} : { source: event.source }),
          durationMs: event.durationMs,
          untrusted: event.untrusted,
          ...(event.error === undefined ? {} : { errorMessage: event.error.message }),
        })),
      }
    case 'progress.note':
      return {
        ...view,
        // A note can say which model runs from here, or how the turn was routed.
        ...(event.model === undefined ? {} : { model: event.model.name }),
        ...(event.route === undefined ? {} : { route: event.route }),
        timeline: [
          ...view.timeline,
          {
            kind: 'note',
            seq: event.seq,
            text: event.text,
            ...(event.stepId === undefined ? {} : { stepId: event.stepId }),
            ...(event.routing === true ? { routing: true as const } : {}),
          },
        ],
      }
    case 'context.compacted': {
      // A value import from contracts would pull its schemas into the window, so the line is made here.
      const sizes = `${String(event.tokensBefore)} → ${String(event.tokensAfter)} tokens`
      const text = `Context compacted to fit the model (${sizes}).`
      return { ...view, timeline: [...view.timeline, { kind: 'note', seq: event.seq, text }] }
    }
    case 'question':
      return { ...view, pending: { kind: 'question', question: event.question } }
    case 'question.answered':
      return view.pending?.kind === 'question' &&
        view.pending.question.id === event.answer.questionId
        ? { ...view, pending: null }
        : view
    case 'approval.request':
      return { ...view, pending: { kind: 'approval', request: event.request } }
    case 'approval.verdict':
      return view.pending?.kind === 'approval' &&
        view.pending.request.id === event.verdict.requestId
        ? { ...view, pending: null }
        : view
    case 'subtask.started':
      return {
        ...view,
        timeline: [
          ...view.timeline,
          {
            kind: 'subtask',
            subtaskId: event.subtaskId,
            title: event.title,
            model: event.model.name,
            state: 'running',
          },
        ],
      }
    case 'subtask.finished':
      return {
        ...view,
        timeline: updateSubtask(view.timeline, event.subtaskId, (item) => ({
          ...item,
          state: event.state,
          summary: event.summary,
        })),
      }
    case 'artifact':
      return {
        ...view,
        timeline: [...view.timeline, { kind: 'artifact', artifact: event.artifact }],
      }
    case 'turn.state':
      return {
        ...view,
        state: event.state,
        pending: TERMINAL.has(event.state) ? null : view.pending,
        draft: TERMINAL.has(event.state) ? '' : view.draft,
      }
    case 'final':
      return {
        ...view,
        draft: '',
        answer: event.result.summary,
        sources: event.result.sources,
        assumptions: event.result.assumptions,
        couldNotDo: event.result.couldNotDo,
        ending: event.result.ending,
        stats: event.result.stats,
      }
    case 'error':
      return {
        ...view,
        draft: '',
        error: {
          code: event.error.code,
          message: event.error.message,
          recoverable: event.recoverable,
        },
      }
  }
}

/**
 * The renderer rule: a turn's view is a pure fold over its events.
 * Replaying a saved session through this draws the same screen as watching it live.
 * An event at or before the last applied `seq` is a duplicate (stream reconnect) and is ignored.
 */
export function reduceTurn(state: TurnView | null, event: TurnEvent): TurnView | null {
  if (state === null) return event.type === 'turn.started' ? openTurn(event) : null
  if (event.turnId !== state.turnId) return state
  // Streamed words are not saved and share the last saved event's seq; everything else moves on.
  if (event.type === 'answer.delta') {
    return event.seq < state.seq ? state : applyEvent(state, event)
  }
  if (event.seq <= state.seq) return state
  return { ...applyEvent(state, event), seq: event.seq }
}

/** Fold a whole event list for one turn. */
export function replayTurn(events: readonly TurnEvent[]): TurnView | null {
  return events.reduce<TurnView | null>(reduceTurn, null)
}
