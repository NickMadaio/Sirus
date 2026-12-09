import {
  SirusError,
  type Answer,
  type Ask,
  type AskRequest,
  type AskResponse,
  type Question,
} from '@sirus/contracts'
import { DENY_ALL_NOTE, denyAll, parseApproval } from './approval-parse.js'
import type { LineReader } from './line-queue.js'
import { createStyle } from './render/style.js'

export interface TerminalAskOptions {
  readonly write: (text: string) => void
  readonly lines: LineReader
  readonly color: boolean
}

const MAX_TRIES = 3

async function askApproval(
  request: Extract<AskRequest, { kind: 'approval' }>['request'],
  signal: AbortSignal,
  options: TerminalAskOptions,
): Promise<AskResponse> {
  const style = createStyle(options.color)
  for (let attempt = 0; attempt < MAX_TRIES; attempt += 1) {
    options.write(style.bold('Approve? [y / n / only 1 and 3] › '))
    const line = await options.lines.read(signal)
    if (line === undefined) break
    const parsed = parseApproval(request, line)
    if (parsed.kind === 'verdict') return { kind: 'verdict', verdict: parsed.verdict }
    options.write(`${style.yellow(parsed.hint)}\n`)
  }
  options.write(`${style.red('Nothing approved.')}\n`)
  return { kind: 'verdict', verdict: denyAll(request, DENY_ALL_NOTE) }
}

function answerFor(question: Question, line: string): Answer {
  const text = line.trim()
  const choices = question.choices ?? []
  const byNumber = /^\d+$/.test(text) ? choices[Number(text) - 1] : undefined
  const byLabel = choices.find((choice) => choice.label.toLowerCase() === text.toLowerCase())
  const picked = byNumber ?? byLabel
  if (picked !== undefined) {
    return { questionId: question.id, choiceId: picked.id, source: 'user' }
  }
  if (text !== '' && question.freeText === true) {
    return { questionId: question.id, text, source: 'user' }
  }
  return { questionId: question.id, pickedForMe: true, source: 'user' }
}

async function askQuestion(
  question: Question,
  signal: AbortSignal,
  options: TerminalAskOptions,
): Promise<AskResponse> {
  options.write(createStyle(options.color).bold('Answer (blank to let me pick) › '))
  const line = await options.lines.read(signal)
  if (line === undefined) {
    return { kind: 'answer', answer: { questionId: question.id, source: 'assumed' } }
  }
  return { kind: 'answer', answer: answerFor(question, line) }
}

/**
 * The `Ask` a terminal provides. The card itself is drawn by the renderer from
 * the `approval.request` / `question` event; this only reads the reply. If
 * input ends, or the answers stay unclear, nothing is approved.
 */
export function createTerminalAsk(options: TerminalAskOptions): Ask {
  return (request, signal) => {
    if (signal.aborted) return Promise.reject(new SirusError('cancelled', 'Cancelled'))
    return request.kind === 'approval'
      ? askApproval(request.request, signal, options)
      : askQuestion(request.question, signal, options)
  }
}
