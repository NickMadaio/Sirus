import { describe, expect, it } from 'vitest'
import { ROUTES, buildPath } from './routes.js'
import {
  AnswerBodySchema,
  CreateProjectBodySchema,
  DEFAULT_SHORTCUT,
  RenameProjectBodySchema,
  SettingsSchema,
  StartTurnBodySchema,
} from './schemas.js'
import { settings } from './fixtures.js'

describe('buildPath', () => {
  it('fills and encodes params', () => {
    expect(buildPath('/api/sessions/:id/turns', { id: 'a b' })).toBe('/api/sessions/a%20b/turns')
    expect(buildPath('/api/health')).toBe('/api/health')
  })

  it('throws on a missing param', () => {
    expect(() => buildPath('/api/sessions/:id')).toThrow(/id/)
  })
})

describe('ROUTES', () => {
  it('lists every documented endpoint once', () => {
    const table = Object.values(ROUTES).map((route) => `${route.method} ${route.path}`)
    expect(new Set(table).size).toBe(table.length)
    expect(table).toContain('POST /api/turns/:turnId/answer')
    expect(table).toContain('DELETE /api/sessions/:id')
    expect(table).toContain('POST /api/projects')
    expect(table).toContain('GET /api/orchestrator')
    expect(table).toContain('POST /api/orchestrator/test')
    expect(table).toContain('GET /api/search/tools')
    expect(table).toContain('POST /api/search/tools/install')
    expect(table).toContain('POST /api/search/tools/remove')
    expect(table).toContain('GET /api/computer/screen')
    expect(table).toContain('POST /api/computer/screen/request')
    expect(table).toContain('PATCH /api/projects/:id')
    expect(table).toContain('DELETE /api/projects/:id')
    expect(table).toContain('GET /api/search/keys')
    expect(table).toContain('PUT /api/search/keys/:provider')
    expect(table).toContain('DELETE /api/search/keys/:provider')
    expect(table).toContain('GET /api/system/memory')
    expect(table).toContain('POST /api/models/load')
    expect(table).toContain('POST /api/models/pull')
    expect(table).toContain('DELETE /api/models/pull')
    expect(table).toContain('GET /api/computer/permissions')
    expect(table).toContain('POST /api/computer/permissions/request')
    expect(table).toContain('POST /api/computer/permissions/reset')
    expect(table).toContain('PATCH /api/settings')
    expect(table).toHaveLength(60)
  })

  it('carries body schemas only where the doc has bodies', () => {
    expect(ROUTES.startTurn.body).toBe(StartTurnBodySchema)
    expect('body' in ROUTES.health).toBe(false)
  })
})

describe('project bodies', () => {
  it('accepts create and select, and rejects a mix or a missing part', () => {
    const parse = (body: unknown) => CreateProjectBodySchema.safeParse(body).success
    expect(parse({ mode: 'create', name: 'Site' })).toBe(true)
    expect(parse({ mode: 'create', name: 'Site', parent: '/h/Work' })).toBe(true)
    expect(parse({ mode: 'select', folder: '/h/repo', name: 'Repo' })).toBe(true)
    expect(parse({ mode: 'select', name: 'Repo' })).toBe(false)
    expect(parse({ mode: 'create', folder: '/h/repo' })).toBe(false)
    expect(parse({ mode: 'other', name: 'x' })).toBe(false)
    expect(RenameProjectBodySchema.safeParse({ name: '' }).success).toBe(false)
  })
})

describe('schemas', () => {
  it('accepts both answer kinds and rejects mixed ones', () => {
    expect(
      AnswerBodySchema.safeParse({ askId: 'a', kind: 'approval', text: 'no, only these two' })
        .success,
    ).toBe(true)
    expect(AnswerBodySchema.safeParse({ askId: 'a', kind: 'question', choice: 'x' }).success).toBe(
      true,
    )
    expect(AnswerBodySchema.safeParse({ askId: 'a', kind: 'other' }).success).toBe(false)
  })

  it('knows the default shortcut', () => {
    expect(SettingsSchema.parse(settings).shortcut).toBe(DEFAULT_SHORTCUT)
  })
})

describe('the decision model setting', () => {
  it('takes a local model name only', () => {
    const parse = (decisionModel: string) =>
      SettingsSchema.safeParse({ ...settings, decisionModel }).success
    expect(parse('tev1:4b')).toBe(true)
    expect(parse('tev1:cloud')).toBe(false)
    expect(parse('big:120b-cloud')).toBe(false)
    expect(parse('https://x.test/m')).toBe(false)
  })
})
