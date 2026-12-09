// @vitest-environment happy-dom
/* eslint-disable @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unnecessary-type-assertion, @typescript-eslint/no-unnecessary-condition, @typescript-eslint/no-unsafe-return -- tests poke at partial doubles */
import { cleanup, fireEvent, render, screen } from '@testing-library/preact'
import { AnswerBodySchema } from '@sirus/app-api'
import { ApprovalRequestSchema, QuestionSchema } from '@sirus/contracts'
import { h } from 'preact'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { APPROVAL, QUESTION } from '../testing/events.js'
import { ApprovalCard } from './ApprovalCard.js'
import { AskCard } from './AskCard.js'
import { QuestionCard } from './QuestionCard.js'

afterEach(cleanup)

const approval = ApprovalRequestSchema.parse(APPROVAL)
const question = QuestionSchema.parse(QUESTION)

function drawApproval() {
  const onAnswer = vi.fn()
  render(h(ApprovalCard, { request: approval, onAnswer }))
  return onAnswer
}

describe('ApprovalCard', () => {
  it('shows the title, numbered items and risk dots', () => {
    drawApproval()
    expect(screen.getByText('Save notes')).toBeTruthy()
    expect(screen.getByText('Write a.md')).toBeTruthy()
    expect(screen.getByLabelText('low risk')).toBeTruthy()
    expect(screen.getByLabelText('medium risk')).toBeTruthy()
    expect(
      screen
        .getAllByRole('button')
        .filter((b) => ['Approve all', 'Deny', 'Options'].includes(b.textContent ?? '')),
    ).toHaveLength(3)
  })

  it('Approve all and Deny send decisions', () => {
    const onAnswer = drawApproval()
    fireEvent.click(screen.getByText('Approve all'))
    fireEvent.click(screen.getByText('Deny'))
    expect(onAnswer).toHaveBeenNthCalledWith(1, {
      askId: 'ask_1',
      kind: 'approval',
      decision: 'approve_all',
    })
    expect(onAnswer).toHaveBeenNthCalledWith(2, {
      askId: 'ask_1',
      kind: 'approval',
      decision: 'deny_all',
    })
  })

  it('Options lets you approve a subset', () => {
    const onAnswer = drawApproval()
    fireEvent.click(screen.getByText('Options'))
    expect(screen.getByText('Approve selected (2)')).toBeTruthy()
    fireEvent.click(screen.getByLabelText('Approve Write b.md'))
    fireEvent.click(screen.getByText('Approve selected (1)'))
    expect(onAnswer).toHaveBeenCalledWith({
      askId: 'ask_1',
      kind: 'approval',
      decision: 'partial',
      itemIds: ['i1'],
    })
    fireEvent.click(screen.getByLabelText('Approve Write b.md'))
    fireEvent.click(screen.getByLabelText('Approve Write a.md'))
    fireEvent.click(screen.getByLabelText('Approve Write a.md'))
    expect(screen.getByText('Approve selected (2)')).toBeTruthy()
  })

  it('sends a free-text reply and clears the box', () => {
    const onAnswer = drawApproval()
    const box = screen.getByLabelText('Reply in your own words') as HTMLInputElement
    const send = screen.getByText('Send') as HTMLButtonElement
    expect(send.disabled).toBe(true)
    fireEvent.input(box, { target: { value: 'no, only these two' } })
    fireEvent.submit(box.closest('form')!)
    expect(onAnswer).toHaveBeenCalledWith({
      askId: 'ask_1',
      kind: 'approval',
      text: 'no, only these two',
    })
    expect(box.value).toBe('')
    fireEvent.submit(box.closest('form')!)
    expect(onAnswer).toHaveBeenCalledTimes(1)
  })

  it('every body it sends passes the API schema', () => {
    const onAnswer = drawApproval()
    fireEvent.click(screen.getByText('Approve all'))
    fireEvent.click(screen.getByText('Options'))
    fireEvent.click(screen.getByLabelText('Approve Write b.md'))
    fireEvent.click(screen.getByText('Approve selected (1)'))
    for (const call of onAnswer.mock.calls)
      expect(AnswerBodySchema.safeParse(call[0]).success).toBe(true)
  })
})

describe('QuestionCard', () => {
  it('sends a choice, free text, or the default', () => {
    const onAnswer = vi.fn()
    render(h(QuestionCard, { question, onAnswer }))
    fireEvent.click(screen.getByText('PDF'))
    const box = screen.getByLabelText('Your answer') as HTMLInputElement
    fireEvent.input(box, { target: { value: 'HTML please' } })
    fireEvent.submit(box.closest('form')!)
    fireEvent.submit(box.closest('form')!)
    fireEvent.click(screen.getByText('Just pick for me'))
    expect(onAnswer.mock.calls.map((c) => c[0])).toEqual([
      { askId: 'q_1', kind: 'question', choice: 'pdf' },
      { askId: 'q_1', kind: 'question', text: 'HTML please' },
      { askId: 'q_1', kind: 'question', choice: 'md' },
    ])
  })

  it('omits what the question does not allow', () => {
    render(
      h(QuestionCard, {
        question: QuestionSchema.parse({ id: 'q', prompt: 'Free?', freeText: true }),
        onAnswer: vi.fn(),
      }),
    )
    expect(screen.queryByText('Markdown')).toBeNull()
    cleanup()
    render(
      h(QuestionCard, {
        question: QuestionSchema.parse({
          id: 'q',
          prompt: 'Pick',
          choices: [{ id: 'a', label: 'A' }],
        }),
        onAnswer: vi.fn(),
      }),
    )
    expect(screen.queryByLabelText('Your answer')).toBeNull()
  })
})

describe('AskCard', () => {
  it('picks the right card for the ask', () => {
    render(h(AskCard, { ask: { kind: 'approval', request: approval }, onAnswer: vi.fn() }))
    expect(screen.getByText('Needs your OK')).toBeTruthy()
    cleanup()
    render(h(AskCard, { ask: { kind: 'question', question }, onAnswer: vi.fn() }))
    expect(screen.getByText('Which format?')).toBeTruthy()
  })
})
