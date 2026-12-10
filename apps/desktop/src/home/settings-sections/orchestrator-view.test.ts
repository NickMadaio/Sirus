import { describe, expect, it } from 'vitest'
import type { OrchestratorInfo } from '@sirus/app-api'
import { getLabel, sizeLabel, statusOf, testLine } from './orchestrator-view.js'

const info: OrchestratorInfo = {
  enabled: true,
  supported: true,
  model: 'tev1:0.8b',
  approxMb: 830,
  installed: false,
}

describe('orchestrator view helpers', () => {
  it('says the size in MB or GB, or nothing', () => {
    expect(sizeLabel(830)).toBe('~830 MB')
    expect(sizeLabel(4400)).toBe('~4.4 GB')
    expect(sizeLabel(0)).toBe('')
    expect(getLabel(info)).toBe('Get it (~830 MB)')
    expect(getLabel({ ...info, approxMb: 0 })).toBe('Get it')
  })

  it('names the state', () => {
    expect(statusOf(info)).toBe('missing')
    expect(statusOf({ ...info, installed: true })).toBe('ready')
    expect(statusOf({ ...info, supported: false })).toBe('unsupported')
  })

  it('writes the test result as one line, or the failure', () => {
    const pick = (choice: string) => ({ choice, confidence: 0.82 })
    const ok = {
      ok: true as const,
      model: 'tev1:0.8b',
      sample: 's',
      skill: pick('research'),
      role: pick('standard'),
      clarify: true,
      ms: 240,
    }
    expect(testLine(ok)).toBe(
      'tev1:0.8b chose research (82%) on a standard model (82%), in 240 ms. It would ask you something first.',
    )
    expect(testLine({ ok: false, error: 'Not installed.' })).toBe('Not installed.')
  })
})
