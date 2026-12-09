import { afterEach, describe, expect, it } from 'vitest'
import { checkTurnStream, type TurnEvent } from '@sirus/contracts'
import type {
  CardAnswer,
  Obj,
  PendingCard,
  SessionPage,
  SirusConnection,
} from './client/reference-client.js'
import {
  THREE_ITEMS,
  codeScript,
  researchScript,
  slowScript,
  startHarness,
  type Harness,
} from './testing/harness.js'
import type { Script } from './testing/scripted-core.js'

let harness: Harness | undefined
afterEach(async () => {
  await harness?.close()
  harness = undefined
})

const byPrompt = (text: string): Script =>
  text.includes('research') ? researchScript : text.includes('slow') ? slowScript : codeScript

async function untilState(
  connection: SirusConnection,
  taskId: string,
  state: string,
): Promise<Obj> {
  for (let tries = 0; tries < 20; tries += 1) {
    const view = await connection.status(taskId, 2000)
    if (view.state === state) return view
  }
  throw new Error(`task never reached ${state}`)
}

/** The first page that already shows the live turn working (its script starts a tick later). */
async function livePage(connection: SirusConnection, sessionId: string): Promise<SessionPage> {
  for (let tries = 0; tries < 50; tries += 1) {
    const page = await connection.getSessionPage(sessionId)
    if (page.events.some((event) => event.type === 'progress.note')) return page
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  throw new Error('the live turn never started')
}

const resultOf = (outcome: { result?: unknown }): { summary: string } =>
  outcome.result as { summary: string }

describe('acceptance 1: tasks, progress, partial approval, cancel', () => {
  it('runs a research and a code task, answers partially, and cancels a third', async () => {
    const cards: PendingCard[] = []
    harness = await startHarness({
      script: byPrompt,
      onApproval: (card): CardAnswer => {
        cards.push(card)
        return { itemIds: ['write', 'push'] }
      },
    })
    const { connection } = harness

    const research = await connection.runTask({ prompt: 'research local LLMs', skill: 'research' })
    expect(research.state).toBe('completed')
    expect(resultOf(research).summary).toBe('Found it.')
    expect(harness.progress).toEqual(
      expect.arrayContaining(['searching the web', 'reading 3 sources']),
    )

    const code = await connection.runTask({ prompt: 'refactor the code', skill: 'code' })
    expect(code.state).toBe('completed')
    expect(cards).toHaveLength(1)
    expect(cards[0]?.items.map((item) => item.id)).toEqual(['write', 'delete', 'push'])
    expect(resultOf(code).summary).toBe('applied: write, push')
    expect(harness.progress).toContain('step: Refactor the module')

    const slow = await connection.startTask({ prompt: 'slow job' })
    const taskId = String(slow.taskId)
    const cancelled = await connection.cancel(taskId)
    expect(cancelled.state).toBe('cancelled')
    expect((await connection.status(taskId)).state).toBe('cancelled')
    const session = await connection.getSession(String(slow.sessionId))
    expect(checkTurnStream(session.events)).toEqual([])
  })

  it('reads "no, only these two" through the core and its confirmation question', async () => {
    const seen: PendingCard[] = []
    harness = await startHarness({
      script: byPrompt,
      readText: () => ['write', 'push'],
      onApproval: (card): CardAnswer => {
        seen.push(card)
        return card.kind === 'approval' ? { text: 'no, only these two' } : { choice: 'yes' }
      },
    })
    const code = await harness.connection.runTask({ prompt: 'refactor the code' })
    expect(seen.map((card) => card.kind)).toEqual(['approval', 'question'])
    expect(resultOf(code).summary).toBe('applied: write, push')
  })

  it('treats a declined confirmation as nothing approved yet, and the card stays up', async () => {
    let round = 0
    harness = await startHarness({
      script: byPrompt,
      readText: () => ['write', 'push', 'delete'],
      onApproval: (card): CardAnswer => {
        round += 1
        if (card.kind === 'approval')
          return round === 1 ? { text: 'yes to all' } : { decision: 'deny_all' }
        return { choice: 'no' }
      },
    })
    const code = await harness.connection.runTask({ prompt: 'refactor the code' })
    expect(resultOf(code).summary).toBe('applied: nothing')
  })

  it('works in poll mode and in the tasks extension', async () => {
    harness = await startHarness({
      script: byPrompt,
      tasksExtension: true,
      onApproval: () => ({ itemIds: ['delete'] }),
    })
    const viaTasks = await harness.connection.runTask({ prompt: 'refactor the code' })
    expect(viaTasks.state).toBe('completed')
    expect(resultOf(viaTasks).summary).toBe('applied: delete')
    const viaPoll = await harness.connection.runTask({ prompt: 'research it', mode: 'poll' })
    expect(viaPoll.state).toBe('completed')
    const blocking = await harness.connection.runTask({ prompt: 'research it', mode: 'blocking' })
    expect(blocking.state).toBe('completed')
  })
})

describe('acceptance 2: confirm-tier approvals always come back as input_required', () => {
  it("surfaces the card with its floors and never approves on the client's behalf", async () => {
    harness = await startHarness({ script: byPrompt })
    const started = await harness.connection.startTask({ prompt: 'refactor the code' })
    const taskId = String(started.taskId)
    const waiting = await untilState(harness.connection, taskId, 'input_required')
    const pending = waiting.pending as {
      askId: string
      items: { id: string }[]
      howToAnswer: string
    }
    expect(pending.askId).toBe(THREE_ITEMS.id)
    expect(pending.items).toHaveLength(3)
    // Nothing moves until the caller answers.
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect((await harness.connection.status(taskId)).state).toBe('input_required')
    await harness.connection.cancel(taskId)
  })

  it('flags items that hit ORION floors, whatever the server floors option names', async () => {
    const request = {
      id: 'floors-1',
      title: 'Send and pay',
      summary: '',
      items: [
        { id: 'a', label: 'Send an email to the team', risk: 'medium' as const },
        { id: 'b', label: 'Pay $20 for the plan', risk: 'high' as const },
        { id: 'c', label: 'Read notes.txt', risk: 'low' as const },
        { id: 'd', label: "Edit SIRUS's own code", risk: 'high' as const },
        { id: 'e', label: 'Grant accessibility permission', risk: 'high' as const },
      ],
    }
    harness = await startHarness({
      script: () => async (turn) => (await turn.approve(request)).join(','),
    })
    const started = await harness.connection.startTask({ prompt: 'do it' })
    const waiting = await untilState(harness.connection, String(started.taskId), 'input_required')
    const pending = waiting.pending as {
      items: { id: string; floors: string[] }[]
      floorItems: string[]
    }
    expect(pending.floorItems).toEqual(['a', 'b', 'd', 'e'])
    expect(pending.items.find((item) => item.id === 'c')?.floors).toEqual([])
    await harness.connection.cancel(String(started.taskId))
  })

  it('never approves an unanswered card: a closed server cancels it', async () => {
    harness = await startHarness({ script: byPrompt })
    const started = await harness.connection.startTask({ prompt: 'refactor the code' })
    await untilState(harness.connection, String(started.taskId), 'input_required')
    expect(await harness.engine.cancelAll()).toBe(1)
    const after = await harness.engine.get(String(started.taskId))
    expect(after.state).toBe('cancelled')
  })
})

describe('acceptance 3: the window into SIRUS', () => {
  it('lists projects and sessions, opens a past session, and sees a live turn', async () => {
    harness = await startHarness({
      script: byPrompt,
      onApproval: () => ({ decision: 'approve_all' }),
    })
    const { connection, core } = harness
    const done = await connection.runTask({ prompt: 'refactor the code', projectId: 'Work' })

    const projects = await connection.listProjects()
    expect(projects.map((project) => project.id)).toContain('Work')
    expect(projects.find((project) => project.id === 'general')).toMatchObject({
      name: 'General',
      kind: 'general',
      folder: expect.any(String) as unknown,
    })
    const sessions = await connection.listSessions('Work')
    expect(sessions.map((session) => session.id)).toEqual([done.sessionId])

    const opened = await connection.getSession(String(done.sessionId))
    expect(checkTurnStream(opened.events)).toEqual([])
    const turnIds = new Set(opened.events.map((event: TurnEvent) => event.turnId))
    expect(turnIds.size).toBe(1)
    const final = opened.events.find((event: TurnEvent) => event.type === 'final')
    expect(final?.type === 'final' && final.result.summary).toBe('applied: write, delete, push')

    // A turn started straight on the core (the app, not MCP) is visible while it runs.
    const outside = await core.sessions.create({ title: 'From the app', projectId: 'Work' })
    const live = await core.startTurn(outside.id, { text: 'slow one' })
    const listed = await connection.listSessions('Work')
    expect(listed.find((session) => session.id === outside.id)?.state).toBe('working')
    const page = await livePage(connection, outside.id)
    expect(page.session.activeTurnId).toBe(live.turnId)
    core.release('go')
    await live.done
    const rest = await connection.getSessionPage(outside.id, page.nextSeq)
    expect(rest.events.at(-1)?.type).toBe('turn.state')
    expect((await connection.getSession(outside.id)).events.length).toBe(rest.nextSeq)
  })
})
