import type { AnswerBody } from '@sirus/app-api'
import type { Question } from '@sirus/contracts'
import { useState } from 'preact/hooks'
import { questionChoice, questionPickForMe, questionText } from './answers.js'

interface Props {
  readonly question: Question
  readonly onAnswer: (body: AnswerBody) => void
}

/** A question about the goal: choice buttons, free text, and "pick for me". */
export function QuestionCard({ question, onAnswer }: Props) {
  const [text, setText] = useState('')
  const send = (): void => {
    const body = questionText(question.id, text)
    if (body !== null) {
      onAnswer(body)
      setText('')
    }
  }
  return (
    <section class="card ask ask-question" aria-label="A question from SIRUS">
      <div class="kicker kicker-violet">
        <span class="dot dot-violet" /> A quick question
      </div>
      <h3 class="ask-title">{question.prompt}</h3>
      {question.choices !== undefined && (
        <div class="ask-choices">
          {question.choices.map((choice) => (
            <button
              key={choice.id}
              type="button"
              class="pill pill-violet"
              onClick={() => {
                onAnswer(questionChoice(question.id, choice.id))
              }}
            >
              {choice.label}
              {choice.detail !== undefined && <small>{choice.detail}</small>}
            </button>
          ))}
        </div>
      )}
      {question.freeText === true && (
        <form
          class="ask-reply"
          onSubmit={(event) => {
            event.preventDefault()
            send()
          }}
        >
          <input
            type="text"
            value={text}
            placeholder="Type an answer"
            aria-label="Your answer"
            onInput={(event) => {
              setText(event.currentTarget.value)
            }}
          />
          <button type="submit" class="mini" disabled={text.trim() === ''}>
            Send
          </button>
        </form>
      )}
      <button
        type="button"
        class="link-btn"
        onClick={() => {
          onAnswer(questionPickForMe(question.id, question.defaultChoiceId))
        }}
      >
        Just pick for me
      </button>
    </section>
  )
}
