import type { Settings } from '@sirus/app-api'
import { describe, expect, it } from 'vitest'
import { mergeSettings } from './settings-patch.js'

const saved: Settings = {
  runtime: { kind: 'ollama', baseUrl: 'http://127.0.0.1:11434' },
  search: { ddgs: true },
  shortcut: 'Control+Option+Space',
  workspaceRoots: ['/a'],
  defaultModel: 'm:4b',
}

describe('mergeSettings', () => {
  it('changes only the keys given', () => {
    expect(mergeSettings(saved, { orchestrator: true })).toEqual({ ...saved, orchestrator: true })
    expect(mergeSettings(saved, { orchestrator: false }).orchestrator).toBe(false)
  })
  it('does not turn a key the patch left out into a change', () => {
    expect(mergeSettings(saved, { orchestrator: undefined })).toEqual(saved)
  })
  it('does not mutate the saved settings', () => {
    mergeSettings(saved, { defaultModel: 'x' })
    expect(saved.defaultModel).toBe('m:4b')
  })
})
