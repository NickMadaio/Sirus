import type { AppClient, SetupStatus, SetupStep } from '@sirus/app-api'
import { useState } from 'preact/hooks'
import { AccountsStep } from './AccountsStep.js'
import { BrainStep } from './BrainStep.js'
import { STEP_COPY } from './copy.js'
import { DoneStep } from './DoneStep.js'
import { ModelsStep } from './ModelsStep.js'
import { PermissionsStep } from './PermissionsStep.js'
import { SearchStep } from './SearchStep.js'
import { currentStep, dotsFor, initialFlow, isFirst, isLastStep, reduceFlow } from './setup-flow.js'
import { messageOf } from './use-async.js'

interface Props {
  readonly client: AppClient
  readonly status: SetupStatus
  /** Run again from Settings: starts at the first step and can be closed. */
  readonly rerun: boolean
  /** Open on this step instead of the first one still to do. */
  readonly startAt?: SetupStep
  /** Leave the flow (setup is finished and saved). */
  readonly onExit: () => void
  /** Leave the flow and start a normal research turn with this question. */
  readonly onTryIt: (question: string) => void
}

function StepBody({
  step,
  client,
  question,
}: {
  readonly step: SetupStep
  readonly client: AppClient
  readonly question: string
}) {
  switch (step) {
    case 'models':
      return <ModelsStep client={client} />
    case 'brain':
      return <BrainStep client={client} />
    case 'search':
      return <SearchStep client={client} />
    case 'accounts':
      return <AccountsStep client={client} />
    case 'permissions':
      return <PermissionsStep client={client} />
    case 'done':
      return <DoneStep question={question} />
  }
}

function Dots({
  flow,
  completed,
}: {
  readonly flow: ReturnType<typeof initialFlow>
  readonly completed: readonly SetupStep[]
}) {
  return (
    <ol class="setup-dots" aria-label="Progress">
      {dotsFor(flow, completed).map((dot) => (
        <li
          key={dot.step}
          class={`setup-dot setup-dot-${dot.status}`}
          aria-current={dot.status === 'current' ? 'step' : undefined}
        >
          <span class="sr-only">{`${STEP_COPY[dot.step].title}${dot.status === 'done' ? ', done' : ''}`}</span>
        </li>
      ))}
    </ol>
  )
}

/** First-run setup: one step per screen, with Back, Skip and Continue, in the app's dark glass look. */
export function SetupFlow({ client, status, rerun, startAt, onExit, onTryIt }: Props) {
  const [flow, setFlow] = useState(() => initialFlow(status.completedSteps, rerun, startAt))
  const [completed, setCompleted] = useState(status.completedSteps)
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const step = currentStep(flow)
  const copy = STEP_COPY[step]

  const advance = (): void => {
    setBusy(true)
    setProblem(null)
    client.setup.completeStep(step).then(
      (next) => {
        setCompleted(next.completedSteps)
        setFlow((state) => reduceFlow(state, 'next'))
        setBusy(false)
      },
      (error: unknown) => {
        setProblem(messageOf(error))
        setBusy(false)
      },
    )
  }
  const finish = (tryIt: boolean): void => {
    setBusy(true)
    setProblem(null)
    client.setup.finish().then(
      () => {
        if (tryIt) onTryIt(status.tryIt.question)
        else onExit()
      },
      (error: unknown) => {
        setProblem(messageOf(error))
        setBusy(false)
      },
    )
  }

  return (
    <div class="setup">
      <section class="setup-card card" aria-labelledby="setup-title">
        <header class="setup-head">
          <span class="star-ring" aria-hidden="true">
            <span class="star-dot" />
          </span>
          <span class="caption">Set up SIRUS</span>
          <Dots flow={flow} completed={completed} />
          {rerun && (
            <button type="button" class="pill pill-quiet setup-close" onClick={onExit}>
              Close
            </button>
          )}
        </header>
        <div class="setup-body">
          <h2 id="setup-title">{copy.title}</h2>
          <p class="setup-blurb">{copy.blurb}</p>
          <StepBody key={step} step={step} client={client} question={status.tryIt.question} />
          {problem !== null && (
            <p class="setup-problem" role="alert">
              {problem}
            </p>
          )}
        </div>
        <footer class="setup-foot">
          <button
            type="button"
            class="pill pill-quiet"
            disabled={isFirst(flow) || busy}
            onClick={() => {
              setFlow((state) => reduceFlow(state, 'back'))
            }}
          >
            Back
          </button>
          <span class="setup-spacer" />
          {isLastStep(flow) ? (
            <>
              <button
                type="button"
                class="pill pill-quiet"
                disabled={busy}
                onClick={() => {
                  finish(false)
                }}
              >
                Finish without trying
              </button>
              <button
                type="button"
                class="pill pill-accent"
                disabled={busy}
                onClick={() => {
                  finish(true)
                }}
              >
                Try it
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                class="pill pill-quiet"
                disabled={busy}
                onClick={() => {
                  setFlow((state) => reduceFlow(state, 'next'))
                }}
              >
                Skip
              </button>
              <button type="button" class="pill pill-accent" disabled={busy} onClick={advance}>
                Continue
              </button>
            </>
          )}
        </footer>
      </section>
    </div>
  )
}
