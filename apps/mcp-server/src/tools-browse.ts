import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'
import type { SessionSummary, SirusCore } from '@sirus/runtime'
import { errorResult, okResult, pageEvents } from './views.js'

const MAX_SESSIONS = 200

const sessionView = (session: SessionSummary): object => ({
  id: session.id,
  title: session.title,
  projectId: session.projectId,
  state: session.state,
  ...(session.activeTurnId === undefined ? {} : { activeTurnId: session.activeTurnId }),
  turnCount: session.turnIds.length,
  createdAt: session.createdAt,
  updatedAt: session.updatedAt,
})

/** The "window into SIRUS": what ORION's project tab reads. Read-only. */
function registerProjects(server: McpServer, core: SirusCore): void {
  server.registerTool(
    'sirus_list_projects',
    {
      description:
        "List SIRUS's projects: each has an id, a name, the folder SIRUS works in for it, a kind " +
        "('general' for broad requests, 'folder' for a project folder) and how many sessions it holds.",
      inputSchema: z.strictObject({}),
    },
    async () => {
      try {
        return okResult({ projects: await core.sessions.listProjects() })
      } catch (error) {
        return errorResult(error)
      }
    },
  )
}

function registerSessions(server: McpServer, core: SirusCore): void {
  server.registerTool(
    'sirus_list_sessions',
    {
      description:
        "List SIRUS sessions, newest first (at most 200), optionally one project's. A session " +
        'whose state is not "idle" has a turn running now, named by activeTurnId; read it live ' +
        'with sirus_get_session.',
      inputSchema: z.strictObject({ projectId: z.string().min(1).optional() }),
    },
    async ({ projectId }) => {
      try {
        const sessions = await core.sessions.list(projectId)
        return okResult({
          sessions: sessions.slice(0, MAX_SESSIONS).map(sessionView),
          total: sessions.length,
        })
      } catch (error) {
        return errorResult(error)
      }
    },
  )
}

function registerSession(server: McpServer, core: SirusCore): void {
  server.registerTool(
    'sirus_get_session',
    {
      description:
        "A session's turn events in order (the same events SIRUS's own app draws from), one " +
        'page at a time. Pass sinceSeq (the nextSeq of the last page) to continue, or to follow ' +
        'a running turn. Group events by turnId to rebuild each turn.',
      inputSchema: z.strictObject({
        sessionId: z.string().min(1),
        sinceSeq: z
          .number()
          .int()
          .min(0)
          .optional()
          .describe("Position in the session's event log to start from (default 0)."),
      }),
    },
    async ({ sessionId, sinceSeq }) => {
      try {
        const { session, events } = await core.sessions.get(sessionId)
        return okResult({ session: sessionView(session), ...pageEvents(events, sinceSeq ?? 0) })
      } catch (error) {
        return errorResult(error)
      }
    },
  )
}

function registerModels(server: McpServer, core: SirusCore): void {
  server.registerTool(
    'sirus_models',
    {
      description: 'The models SIRUS can use: installed, loaded, and what each probe learned.',
      inputSchema: z.strictObject({}),
    },
    async () => {
      try {
        return okResult(await core.models())
      } catch (error) {
        return errorResult(error)
      }
    },
  )
}

function registerSkills(server: McpServer, core: SirusCore): void {
  server.registerTool(
    'sirus_list_skills',
    {
      description:
        "List the user's SIRUS skills (instruction folders with a SKILL.md): name, description, " +
        "where it came from ('global' or 'project'), whether it is on, and what is wrong with a " +
        "skill that cannot be used, and a project skill that is not trusted yet. Pass projectId to include that project's own skills.",
      inputSchema: z.strictObject({ projectId: z.string().min(1).optional() }),
    },
    async ({ projectId }) => {
      try {
        const { globalDir, skills } = await core.skills.list(projectId)
        return okResult({ globalDir, skills })
      } catch (error) {
        return errorResult(error)
      }
    },
  )
}

export function registerBrowseTools(server: McpServer, core: SirusCore): void {
  registerProjects(server, core)
  registerSessions(server, core)
  registerSession(server, core)
  registerModels(server, core)
  registerSkills(server, core)
}
