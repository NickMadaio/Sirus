import { z } from 'zod'
import type { Route } from './routes.js'
import {
  PermissionsCheckSchema,
  SetupAccountsBodySchema,
  SetupAccountsSchema,
  SetupBrainBodySchema,
  SetupBrainDoneSchema,
  SetupBrainFindSchema,
  SetupBrainQuerySchema,
  SetupModelsSchema,
  SetupPermissionsSchema,
  SetupProbeBodySchema,
  SetupProbeResultSchema,
  SetupSearchBodySchema,
  SetupSearchQuerySchema,
  SetupSearchSchema,
  SetupStatusSchema,
  UseRuntimeBodySchema,
} from './setup-schemas.js'

const Empty = z.object({})

/** The first-run setup surface. Each step has a read and, where it changes something, an apply. */
export const SETUP_ROUTES = {
  setupStatus: { method: 'GET', path: '/api/setup', response: SetupStatusSchema },
  setupCompleteStep: {
    method: 'POST',
    path: '/api/setup/steps/:step/complete',
    body: Empty,
    response: SetupStatusSchema,
  },
  setupFinish: {
    method: 'POST',
    path: '/api/setup/finish',
    body: Empty,
    response: SetupStatusSchema,
  },
  setupModels: { method: 'GET', path: '/api/setup/models', response: SetupModelsSchema },
  setupRuntime: {
    method: 'POST',
    path: '/api/setup/runtime',
    body: UseRuntimeBodySchema,
    response: SetupModelsSchema,
  },
  setupProbe: {
    method: 'POST',
    path: '/api/setup/probe',
    body: SetupProbeBodySchema,
    response: SetupProbeResultSchema,
  },
  setupBrain: {
    method: 'GET',
    path: '/api/setup/brain',
    query: SetupBrainQuerySchema,
    response: SetupBrainFindSchema,
  },
  setupBrainApply: {
    method: 'POST',
    path: '/api/setup/brain',
    body: SetupBrainBodySchema,
    response: SetupBrainDoneSchema,
  },
  setupSearch: {
    method: 'GET',
    path: '/api/setup/search',
    query: SetupSearchQuerySchema,
    response: SetupSearchSchema,
  },
  setupSearchApply: {
    method: 'POST',
    path: '/api/setup/search',
    body: SetupSearchBodySchema,
    response: SetupSearchSchema,
  },
  setupAccounts: { method: 'GET', path: '/api/setup/accounts', response: SetupAccountsSchema },
  setupAccountsApply: {
    method: 'POST',
    path: '/api/setup/accounts',
    body: SetupAccountsBodySchema,
    response: SetupAccountsSchema,
  },
  setupPermissions: {
    method: 'GET',
    path: '/api/setup/permissions',
    response: SetupPermissionsSchema,
  },
  setupPermissionsCheck: {
    method: 'POST',
    path: '/api/setup/permissions/check',
    body: Empty,
    response: PermissionsCheckSchema,
  },
} as const satisfies Record<string, Route>
