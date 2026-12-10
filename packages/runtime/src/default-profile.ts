import {
  PROBE_TEST_IDS,
  TIER_DEFAULTS,
  type ModelInfo,
  type ModelProfile,
  type ProbeTestId,
  type ProbeTestResult,
  type ProviderKind,
} from '@sirus/contracts'
import { deriveTier } from '@sirus/models'

export interface DefaultProfileInputs {
  readonly info: ModelInfo
  readonly runtimeId: string
  readonly runtimeKind: ProviderKind
  readonly probedAtMs: number
  /** The runtime reports thinking support, so `think: false` can be sent to switch it off. */
  readonly thinkingCapable?: boolean
}

/** The context a model is run at when nothing else says: its tier's default. */
export function defaultNumCtx(info: ModelInfo): number {
  return TIER_DEFAULTS[deriveTier({ parameterSize: info.parameterSize, sizeBytes: info.sizeBytes })]
    .numCtx
}

function notRun(id: ProbeTestId): ProbeTestResult {
  return { id, name: id, pass: null, measure: {}, notes: ['not probed: default profile'] }
}

/**
 * A cautious stand-in for a model that has not been probed: JSON call mode
 * (works with the most models), a small tool budget, and no claims about speed.
 * It is never saved; `sirus probe` makes the real one.
 */
export function createDefaultProfile(inputs: DefaultProfileInputs): ModelProfile {
  const { info } = inputs
  const tier = deriveTier({ parameterSize: info.parameterSize, sizeBytes: info.sizeBytes })
  const numCtx = defaultNumCtx(info)
  const tests = Object.fromEntries(PROBE_TEST_IDS.map((id) => [id, notRun(id)])) as Record<
    ProbeTestId,
    ProbeTestResult
  >
  return {
    model: info.name,
    digest: info.digest,
    runtimeId: inputs.runtimeId,
    runtimeKind: inputs.runtimeKind,
    runtimeVersion: 'unknown',
    probedAt: new Date(inputs.probedAtMs).toISOString(),
    probeVersion: 1,
    capabilitiesLabel: [],
    callMode: 'json',
    nativeTools: false,
    argAccuracy: 0,
    callRestraint: false,
    parallelCalls: 'none',
    sequentialOk: false,
    jsonReliability: 0,
    jsonWithThinkOk: false,
    textModeOk: false,
    thinking: inputs.thinkingCapable === true ? 'optional' : 'none',
    thinkLevels: [],
    thinkOverheadTokens: 0,
    vision: false,
    maxUsefulCtx: numCtx,
    recommendedNumCtx: numCtx,
    tokensPerSec: 0,
    promptTokensPerSec: 0,
    coldLoadSec: 0,
    memoryGB: 0,
    tooSlow: false,
    toolBudget: 4,
    editFormat: 'wholeFile',
    sampling: {},
    tier,
    notes: ['default profile: this model has not been probed'],
    tests,
  }
}
