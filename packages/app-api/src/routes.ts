import { z } from 'zod'
import {
  AcceptedSchema,
  AnswerBodySchema,
  CreateSkillBodySchema,
  CreateProjectBodySchema,
  CreateSessionBodySchema,
  HealthSchema,
  ModelSummarySchema,
  PatchSessionBodySchema,
  ProjectSummarySchema,
  RenameProjectBodySchema,
  SessionDetailSchema,
  SessionSummarySchema,
  SettingsPatchSchema,
  SettingsSchema,
  SkillInfoSchema,
  SkillsResponseSchema,
  SkillsQuerySchema,
  StartTurnBodySchema,
  StartTurnResponseSchema,
  SteerBodySchema,
  UnloadedSchema,
  UnloadModelBodySchema,
} from './schemas.js'
import { BRAIN_ROUTES } from './brain-routes.js'
import { BROWSER_ROUTES } from './browser-routes.js'
import { MODEL_ROUTES } from './model-routes.js'
import { ORCHESTRATOR_ROUTES } from './orchestrator-routes.js'
import { SCREEN_ROUTES } from './screen-routes.js'
import { SEARCH_KEYS_ROUTES } from './search-keys-routes.js'
import { SEARCH_TOOLS_ROUTES } from './search-tools-routes.js'
import { SETUP_ROUTES } from './setup-routes.js'

export type HttpMethod = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE'

export interface Route {
  readonly method: HttpMethod
  /** Express-style path; `:name` segments are path params. */
  readonly path: string
  readonly body?: z.ZodType
  readonly query?: z.ZodType
  readonly response: z.ZodType
}

const SessionsQuerySchema = z.object({ project: z.string().min(1).optional() })

/** The whole HTTP surface as data, so the server mounts exactly what the client calls. */
export const ROUTES = {
  health: { method: 'GET', path: '/api/health', response: HealthSchema },
  models: { method: 'GET', path: '/api/models', response: z.array(ModelSummarySchema) },
  /**
   * Unload one model. 409 when no turn may be interrupted, or for a model SIRUS did not load
   * unless the body says `confirmed: true` (the user agreed). Only that model is touched.
   */
  unloadModel: {
    method: 'POST',
    path: '/api/models/unload',
    body: UnloadModelBodySchema,
    response: UnloadedSchema,
  },
  projects: { method: 'GET', path: '/api/projects', response: z.array(ProjectSummarySchema) },
  /** Make a project folder, or adopt an existing one. 400 for a folder SIRUS will not use. */
  createProject: {
    method: 'POST',
    path: '/api/projects',
    body: CreateProjectBodySchema,
    response: ProjectSummarySchema,
  },
  renameProject: {
    method: 'PATCH',
    path: '/api/projects/:id',
    body: RenameProjectBodySchema,
    response: ProjectSummarySchema,
  },
  /**
   * Forget a project: its chats move to General and its folder on disk is left alone. 400 for
   * General; 409 while a chat in it is running.
   */
  removeProject: { method: 'DELETE', path: '/api/projects/:id', response: AcceptedSchema },
  sessions: {
    method: 'GET',
    path: '/api/sessions',
    query: SessionsQuerySchema,
    response: z.array(SessionSummarySchema),
  },
  createSession: {
    method: 'POST',
    path: '/api/sessions',
    body: CreateSessionBodySchema,
    response: SessionSummarySchema,
  },
  session: { method: 'GET', path: '/api/sessions/:id', response: SessionDetailSchema },
  patchSession: {
    method: 'PATCH',
    path: '/api/sessions/:id',
    body: PatchSessionBodySchema,
    response: SessionSummarySchema,
  },
  /** Move a chat to SIRUS's trash folder. 409 while a turn in it is running or waiting. */
  deleteSession: { method: 'DELETE', path: '/api/sessions/:id', response: AcceptedSchema },
  startTurn: {
    method: 'POST',
    path: '/api/sessions/:id/turns',
    body: StartTurnBodySchema,
    response: StartTurnResponseSchema,
  },
  answer: {
    method: 'POST',
    path: '/api/turns/:turnId/answer',
    body: AnswerBodySchema,
    response: AcceptedSchema,
  },
  cancel: { method: 'POST', path: '/api/turns/:turnId/cancel', response: AcceptedSchema },
  steer: {
    method: 'POST',
    path: '/api/turns/:turnId/steer',
    body: SteerBodySchema,
    response: AcceptedSchema,
  },
  /** The user's skills, invalid ones included (with `problems`); `?projectId=` adds that project's. */
  skills: {
    method: 'GET',
    path: '/api/skills',
    query: SkillsQuerySchema,
    response: SkillsResponseSchema,
  },
  /** Make a global skill from a short template. 409 when the name is taken. */
  createSkill: {
    method: 'POST',
    path: '/api/skills',
    body: CreateSkillBodySchema,
    response: SkillInfoSchema,
  },
  settings: { method: 'GET', path: '/api/settings', response: SettingsSchema },
  putSettings: {
    method: 'PUT',
    path: '/api/settings',
    body: SettingsSchema,
    response: SettingsSchema,
  },
  /**
   * Change some settings without sending the rest, so a screen holding an old copy cannot undo
   * what another changed.
   */
  patchSettings: {
    method: 'PATCH',
    path: '/api/settings',
    body: SettingsPatchSchema,
    response: SettingsSchema,
  },
  ...MODEL_ROUTES,
  ...ORCHESTRATOR_ROUTES,
  ...SETUP_ROUTES,
  ...BRAIN_ROUTES,
  ...BROWSER_ROUTES,
  ...SCREEN_ROUTES,
  ...SEARCH_TOOLS_ROUTES,
  ...SEARCH_KEYS_ROUTES,
} as const satisfies Record<string, Route>

export type RouteName = keyof typeof ROUTES

/** The Server-Sent Events endpoint (not a JSON route). */
export const STREAM_PATH = '/api/stream'

/** Fill `:name` segments, URL-encoding each value. Throws if one is missing. */
export function buildPath(path: string, params: Readonly<Record<string, string>> = {}): string {
  return path.replace(/:([A-Za-z]+)/g, (_match, name: string) => {
    const value = params[name]
    if (value === undefined) throw new Error(`Missing path parameter "${name}" for ${path}`)
    return encodeURIComponent(value)
  })
}
