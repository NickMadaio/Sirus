import { AppApiError, type AppClient } from '@sirus/app-api'
import { latestTurn, replayThread, type Thread } from './thread.js'

/** A cancelled turn takes a moment to wind down, so deleting right after can still be refused. */
const TRIES = 12
const PAUSE_MS = 100

const realWait = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms)
  })

export interface DeleteInput {
  readonly client: AppClient
  readonly id: string
  /** Cancel the chat's running turn first. */
  readonly stop: boolean
  /** The thread already loaded for this chat, if any. */
  readonly thread: Thread | undefined
  readonly wait?: ((ms: number) => Promise<void>) | undefined
}

const isConflict = (error: unknown): boolean => error instanceof AppApiError && error.status === 409

/** Cancel the newest turn. A turn that already ended is fine: the delete says what is left. */
async function stopLatest(client: AppClient, id: string, loaded: Thread | undefined) {
  const thread = loaded ?? replayThread((await client.session(id)).events)
  const turn = latestTurn(thread)
  if (turn === null) return
  await client.cancel(turn.turnId).catch(() => undefined)
}

/** Delete the chat; with `stop`, cancel it first and retry while it finishes stopping. */
export async function deleteWhenStopped(input: DeleteInput): Promise<void> {
  const { client, id } = input
  if (!input.stop) {
    await client.deleteSession(id)
    return
  }
  await stopLatest(client, id, input.thread)
  const wait = input.wait ?? realWait
  for (let attempt = 1; ; attempt += 1) {
    try {
      await client.deleteSession(id)
      return
    } catch (error) {
      if (!isConflict(error) || attempt >= TRIES) throw error
      await wait(PAUSE_MS)
    }
  }
}
