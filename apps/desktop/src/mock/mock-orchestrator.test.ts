import { describe, expect, it } from 'vitest'
import type { Settings } from '@sirus/app-api'
import { SEED_SETTINGS } from './seed.js'
import { createMockOrchestrator, MOCK_DECISION_MODEL } from './mock-orchestrator.js'

const with_ = (settings: Settings, installed: boolean) =>
  createMockOrchestrator({ settings: () => settings, installed: () => installed })

describe('the mock orchestrator', () => {
  it('is off and not installed at first, so the section offers the download', async () => {
    const { orchestrator } = with_({ ...SEED_SETTINGS, orchestrator: undefined }, false)
    expect(await orchestrator()).toMatchObject({
      model: MOCK_DECISION_MODEL.name,
      installed: false,
      enabled: false,
    })
  })

  it('turns on by itself once installed, unless the setting says otherwise', async () => {
    const auto = { ...SEED_SETTINGS } as Settings & { orchestrator?: boolean }
    delete auto.orchestrator
    expect((await with_(auto, true).orchestrator()).enabled).toBe(true)
    expect(
      (await with_({ ...SEED_SETTINGS, orchestrator: false }, true).orchestrator()).enabled,
    ).toBe(false)
  })

  it('tests only when installed', async () => {
    expect((await with_(SEED_SETTINGS, false).testOrchestrator()).ok).toBe(false)
    const ok = await with_(SEED_SETTINGS, true).testOrchestrator()
    expect(ok.ok && ok.skill.choice).toBe('research')
  })
})
