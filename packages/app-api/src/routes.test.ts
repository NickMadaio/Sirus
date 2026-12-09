import { describe, expect, it } from 'vitest'
import { ROUTES, buildPath } from './routes.js'
import {
  AnswerBodySchema,
  DEFAULT_SHORTCUT,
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
    expect(table).toHaveLength(33)
  })

  it('carries body schemas only where the doc has bodies', () => {
    expect(ROUTES.startTurn.body).toBe(StartTurnBodySchema)
    expect('body' in ROUTES.health).toBe(false)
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
