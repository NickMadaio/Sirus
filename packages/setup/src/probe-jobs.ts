import type { ProbeState } from '@sirus/app-api'

export interface ProbeJobView {
  readonly state: ProbeState
  readonly message?: string
}

interface Job {
  readonly state: 'running' | 'failed' | 'done'
  readonly message?: string
}

/**
 * The probes setup started, one at a time (they share the runtime), kept in memory. A finished
 * probe leaves its profile in the profile store; this only remembers what is running or failed.
 */
export interface ProbeJobs {
  view(model: string): ProbeJobView | undefined
  running(): boolean
  /** Queue `work` behind the probes already queued. It reports progress through `note`. */
  enqueue(model: string, work: (note: (message: string) => void) => Promise<void>): void
  /** Resolves when nothing is queued or running. */
  whenIdle(): Promise<void>
}

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : 'The probe stopped unexpectedly.'

export function createProbeJobs(): ProbeJobs {
  let jobs: ReadonlyMap<string, Job> = new Map()
  let tail: Promise<void> = Promise.resolve()
  let pending = 0

  const set = (model: string, job: Job): void => {
    jobs = new Map([...jobs, [model, job]])
  }

  return {
    view(model) {
      const job = jobs.get(model)
      if (job === undefined || job.state === 'done') return undefined
      return { state: job.state, ...(job.message === undefined ? {} : { message: job.message }) }
    },
    running: () => pending > 0,
    enqueue(model, work) {
      pending += 1
      set(model, { state: 'running', message: 'Waiting for its turn' })
      tail = tail.then(async () => {
        set(model, { state: 'running', message: 'Starting' })
        try {
          await work((message) => {
            set(model, { state: 'running', message })
          })
          set(model, { state: 'done' })
        } catch (error) {
          set(model, { state: 'failed', message: messageOf(error) })
        } finally {
          pending -= 1
        }
      })
    },
    whenIdle: () => tail,
  }
}
