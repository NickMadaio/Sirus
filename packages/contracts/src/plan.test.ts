import { describe, expect, it } from 'vitest'
import { PlanSchema, PlanStepSchema, STEP_STATUSES } from './plan.js'

const plan = {
  steps: [
    { id: 's1', title: 'Find the pricing pages', status: 'done' },
    { id: 's2', title: 'Compare plans', status: 'running', note: 'Assuming monthly billing' },
    { id: 's3', title: 'Write the table', status: 'pending' },
  ],
  risk: 'medium',
  waitsForApproval: false,
  startsAfterMs: 20000,
}

describe('PlanSchema', () => {
  it('accepts a whole checklist', () => {
    expect(PlanSchema.parse(plan)).toEqual(plan)
  })

  it('lists the step statuses', () => {
    expect(STEP_STATUSES).toEqual(['pending', 'running', 'done', 'failed', 'skipped'])
  })

  it.each([
    ['no steps', { steps: [] }],
    ['duplicate step ids', { steps: [plan.steps[0], plan.steps[0]] }],
    ['negative start window', { startsAfterMs: -1 }],
  ])('rejects %s', (_label, patch) => {
    expect(PlanSchema.safeParse({ ...plan, ...patch }).success).toBe(false)
  })

  it('rejects an unknown step status', () => {
    expect(PlanStepSchema.safeParse({ id: 's1', title: 't', status: 'blocked' }).success).toBe(
      false,
    )
  })
})
