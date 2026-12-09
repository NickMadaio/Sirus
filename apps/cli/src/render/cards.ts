import type { ApprovalItem, ApprovalRequest, Plan, Question } from '@sirus/contracts'
import { indent } from './format.js'
import type { Style } from './style.js'

const PLAN_MARK = {
  pending: '☐',
  running: '▶',
  done: '☑',
  failed: '☒',
  skipped: '–',
} as const

export function renderPlan(plan: Plan, style: Style): string {
  const lines = plan.steps.map((step) => {
    const note = step.note === undefined ? '' : style.dim(` (${step.note})`)
    return `  ${PLAN_MARK[step.status]} ${step.title}${note}`
  })
  const gate = plan.waitsForApproval ? ' · waits for your OK' : ''
  return `${style.bold('Plan')} ${style.dim(`(risk: ${plan.risk}${gate})`)}\n${lines.join('\n')}\n`
}

function riskStyle(risk: ApprovalItem['risk'], style: Style): (text: string) => string {
  if (risk === 'high') return style.red
  return risk === 'medium' ? style.yellow : style.green
}

/** The approval card: title, numbered items with their risk, and a one-line summary. */
export function renderApprovalCard(request: ApprovalRequest, style: Style): string {
  const items = request.items.map((item, index) => {
    const risk = riskStyle(item.risk, style)(`[${item.risk} risk]`)
    const detail = item.detail === undefined ? '' : `\n${indent(style.dim(item.detail), '     ')}`
    return `  ${String(index + 1)}. ${item.label} ${risk}${detail}`
  })
  const summary = request.summary === '' ? '' : `${style.dim(request.summary)}\n`
  return `${style.yellow('?')} ${style.bold(request.title)}\n${summary}${items.join('\n')}\n`
}

export function renderQuestion(question: Question, style: Style): string {
  const choices = (question.choices ?? []).map((choice, index) => {
    const detail = choice.detail === undefined ? '' : style.dim(` - ${choice.detail}`)
    return `  ${String(index + 1)}. ${choice.label}${detail}`
  })
  const hint = question.freeText === true ? '  (or type an answer)\n' : ''
  const body = choices.length === 0 ? '' : `${choices.join('\n')}\n`
  return `${style.cyan('?')} ${style.bold(question.prompt)}\n${body}${hint}`
}
