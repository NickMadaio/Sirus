import { describe, expect, it } from 'vitest'
import { baseSettings } from './testing/fakes.js'
import { TRY_IT_QUESTION, statusOf, withSetupFinished, withStepCompleted } from './setup-state.js'

describe('setup state', () => {
  it('needs a first run until setup is finished', () => {
    const status = statusOf(baseSettings)
    expect(status.firstRunNeeded).toBe(true)
    expect(status.completedSteps).toEqual([])
    expect(status.tryIt.question).toBe(TRY_IT_QUESTION)
  })

  it('records a step once, in the fixed order, without changing the input', () => {
    const first = withStepCompleted(baseSettings, 'search')
    const second = withStepCompleted(first, 'models')
    const again = withStepCompleted(second, 'search')
    expect(statusOf(again).completedSteps).toEqual(['models', 'search'])
    expect(baseSettings.setup).toBeUndefined()
    expect(first.setup?.completedSteps).toEqual(['search'])
  })

  it('finishing sets the time, and a re-run keeps the first one', () => {
    const done = withSetupFinished(
      withStepCompleted(baseSettings, 'models'),
      '2026-12-09T10:00:00.000Z',
    )
    expect(statusOf(done)).toMatchObject({
      firstRunNeeded: false,
      completedAt: '2026-12-09T10:00:00.000Z',
      completedSteps: ['models', 'done'],
    })
    const again = withSetupFinished(done, '2027-01-01T00:00:00.000Z')
    expect(again.setup?.completedAt).toBe('2026-12-09T10:00:00.000Z')
  })

  it('keeps the rest of the settings', () => {
    const next = withStepCompleted({ ...baseSettings, defaultModel: 'm' }, 'brain')
    expect(next.defaultModel).toBe('m')
  })
})
