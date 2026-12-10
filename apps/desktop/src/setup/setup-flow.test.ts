import { SETUP_STEPS } from '@sirus/app-api'
import { describe, expect, it } from 'vitest'
import {
  currentStep,
  dotsFor,
  initialFlow,
  FLOW_STEPS,
  isFirst,
  isLastStep,
  reduceFlow,
  startIndex,
  stepProgress,
} from './setup-flow.js'

describe('the setup flow state machine', () => {
  it('starts on the first step on a clean first run', () => {
    const flow = initialFlow()
    expect(currentStep(flow)).toBe('models')
    expect(isFirst(flow)).toBe(true)
    expect(isLastStep(flow)).toBe(false)
  })

  it('resumes at the first step not yet done, and re-runs from the top', () => {
    expect(startIndex(['models', 'brain'], false)).toBe(2)
    expect(startIndex(['models', 'search'], false)).toBe(1)
    expect(startIndex([...SETUP_STEPS], false)).toBe(0)
    expect(startIndex(['models', 'brain'], true)).toBe(0)
  })

  it('moves forward and back one step at a time, never past either end', () => {
    let flow = initialFlow()
    expect(reduceFlow(flow, 'back')).toEqual(flow)
    const seen = [currentStep(flow)]
    for (let i = 0; i < SETUP_STEPS.length + 3; i += 1) {
      flow = reduceFlow(flow, 'next')
      seen.push(currentStep(flow))
    }
    expect(seen.slice(0, SETUP_STEPS.length)).toEqual([...SETUP_STEPS])
    expect(isLastStep(flow)).toBe(true)
    expect(currentStep(reduceFlow(flow, 'next'))).toBe('done')
    expect(currentStep(reduceFlow(flow, 'back'))).toBe('permissions')
  })

  it('jumps to a named step, and ignores one it does not know', () => {
    const flow = initialFlow()
    expect(currentStep(reduceFlow(flow, { goto: 'search' }))).toBe('search')
    expect(reduceFlow(flow, { goto: 'banana' as never })).toEqual(flow)
  })

  it('does not change the state it was given', () => {
    const flow = initialFlow()
    reduceFlow(flow, 'next')
    expect(flow.index).toBe(0)
  })

  it('draws one dot per step: current, done, to do', () => {
    const flow = reduceFlow(initialFlow(), 'next')
    const dots = dotsFor(flow, ['models'])
    expect(dots).toHaveLength(SETUP_STEPS.length)
    expect(dots.map((d) => d.status)).toEqual(['done', 'current', 'todo', 'todo', 'todo', 'todo'])
  })
})

describe('opening at a chosen step', () => {
  it('starts on that step when asked, finished or not', () => {
    expect(initialFlow(['models'], true, 'brain').index).toBe(FLOW_STEPS.indexOf('brain'))
    expect(initialFlow([...FLOW_STEPS], false, 'brain').index).toBe(FLOW_STEPS.indexOf('brain'))
  })

  it('falls back to the usual start without one', () => {
    expect(initialFlow(['models'], false).index).toBe(1)
    expect(initialFlow(['models'], true).index).toBe(0)
  })
})

describe('stepProgress', () => {
  it('counts from step 1 and starts the bar empty', () => {
    expect(stepProgress({ index: 0 })).toEqual({
      position: 1,
      total: FLOW_STEPS.length,
      percent: 0,
    })
  })

  it('reaches 100 percent on the last step', () => {
    const last = stepProgress({ index: FLOW_STEPS.length - 1 })
    expect(last.position).toBe(FLOW_STEPS.length)
    expect(last.percent).toBe(100)
  })

  it('stays inside the flow for an out-of-range index', () => {
    expect(stepProgress({ index: -4 }).position).toBe(1)
    expect(stepProgress({ index: 99 }).position).toBe(FLOW_STEPS.length)
  })
})
