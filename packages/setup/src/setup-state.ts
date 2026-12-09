import {
  SETUP_STEPS,
  type Settings,
  type SetupRecord,
  type SetupStatus,
  type SetupStep,
} from '@sirus/app-api'

/** A short, ordinary research question: it shows a whole turn (search, read, answer, sources). */
export const TRY_IT_QUESTION =
  'In a few short paragraphs, what is retrieval-augmented generation and when is it worth using? ' +
  'Look it up and give your sources.'

const EMPTY: SetupRecord = { completedSteps: [] }

const recordOf = (settings: Settings): SetupRecord => settings.setup ?? EMPTY

/** Steps in their fixed order, each once. */
function ordered(steps: readonly SetupStep[]): SetupStep[] {
  return SETUP_STEPS.filter((step) => steps.includes(step))
}

export function statusOf(settings: Settings): SetupStatus {
  const { completedSteps, completedAt } = recordOf(settings)
  return {
    firstRunNeeded: completedAt === undefined,
    completedSteps: ordered(completedSteps),
    ...(completedAt === undefined ? {} : { completedAt }),
    tryIt: { question: TRY_IT_QUESTION },
  }
}

/** The settings with `step` marked done (or skipped: a skipped step counts, and can be redone). */
export function withStepCompleted(settings: Settings, step: SetupStep): Settings {
  const record = recordOf(settings)
  const completedSteps = ordered([...record.completedSteps, step])
  return { ...settings, setup: { ...record, completedSteps } }
}

/** The settings with setup finished at `iso`. The first finish time is kept on a re-run. */
export function withSetupFinished(settings: Settings, iso: string): Settings {
  const record = recordOf(settings)
  return {
    ...settings,
    setup: {
      completedSteps: ordered([...record.completedSteps, 'done']),
      completedAt: record.completedAt ?? iso,
    },
  }
}
