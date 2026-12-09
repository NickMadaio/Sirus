/**
 * Test helpers for packages that build on the contracts. Import from
 * `@sirus/contracts/testing`; never from product code.
 */
import type { ModelProfile } from './model-profile.js'
import { PROBE_TEST_IDS, type ProbeTestId, type ProbeTestResult } from './probe-result.js'

function passingTest(id: ProbeTestId): ProbeTestResult {
  return { id, name: `test ${id}`, pass: true, measure: { testSec: 1 }, notes: [] }
}

/** A complete, valid profile for an imaginary model. Override any field with `patch`. */
export function sampleProfile(patch: Partial<ModelProfile> = {}): ModelProfile {
  const tests = Object.fromEntries(PROBE_TEST_IDS.map((id) => [id, passingTest(id)]))
  return {
    model: 'example:9b',
    digest: '6488c96fa5faab64bb65cbd30d4289e20e6130ef535a93ef9a49f42eda893ea7',
    runtimeId: 'ollama',
    runtimeKind: 'ollama',
    runtimeVersion: '0.40.21',
    probedAt: '2026-12-09T00:39:22.943Z',
    probeVersion: 2,
    capabilitiesLabel: ['completion', 'tools', 'thinking'],
    callMode: 'native',
    nativeTools: true,
    argAccuracy: 1,
    callRestraint: true,
    parallelCalls: 'parallel',
    sequentialOk: true,
    jsonReliability: 1,
    jsonWithThinkOk: true,
    textModeOk: true,
    thinking: 'optional',
    thinkLevels: [],
    thinkOverheadTokens: 443,
    vision: false,
    maxUsefulCtx: 32330,
    recommendedNumCtx: 32768,
    tokensPerSec: 15.3,
    promptTokensPerSec: 386,
    coldLoadSec: 2.1,
    memoryGB: 6.67,
    tooSlow: false,
    toolBudget: 8,
    editFormat: 'searchReplace',
    sampling: { temperature: 1, topP: 0.95, topK: 20, presencePenalty: 1.5 },
    tier: 'small',
    notes: [],
    tests: tests as ModelProfile['tests'],
    ...patch,
  }
}
