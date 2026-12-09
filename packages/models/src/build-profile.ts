import {
  ModelProfileSchema,
  parseContract,
  toIsoTimestamp,
  type CallMode,
  type ModelDetails,
  type ModelInfo,
  type ModelProfile,
  type ModelTier,
  type ParallelCalls,
  type ProbeTestId,
  type ProbeTestResult,
  type ProviderKind,
} from '@sirus/contracts'
import { decideCallMode } from './decide-call-mode.js'
import { deriveContext, deriveTier, deriveToolBudget, type ContextFacts } from './derive-tier.js'
import { measureBool, measureNumber, measureString, measureStrings } from './measure.js'
import { PROBE_VERSION } from './probe-version.js'

export interface ProfileInputs {
  readonly info: ModelInfo
  readonly details: ModelDetails
  readonly runtimeId: string
  readonly runtimeKind: ProviderKind
  readonly runtimeVersion: string
  readonly probedAtMs: number
  readonly numCtx: number
  /** Bytes the runtime reports resident for this model after the probe, or 0 if unknown. */
  readonly residentBytes: number
  readonly tests: Readonly<Record<ProbeTestId, ProbeTestResult>>
}

const PARALLEL = ['none', 'sequentialOnly', 'parallel'] as const
const THINKING = ['none', 'optional', 'forced'] as const
const LEVELS = ['low', 'medium', 'high'] as const
const GB = 1e9

function describeLabels(details: ModelDetails): readonly string[] {
  const caps = details.capabilities
  return [
    'completion',
    ...(caps.tools ? ['tools'] : []),
    ...(caps.thinking ? ['thinking'] : []),
    ...(caps.vision ? ['vision'] : []),
    ...(caps.embedding ? ['embedding'] : []),
  ]
}

interface Facts {
  readonly callMode: CallMode
  readonly tier: ModelTier
  readonly context: ContextFacts
  readonly parallelCalls: ParallelCalls
  readonly argAccuracy: number
  readonly callRestraint: boolean
  readonly sequentialOk: boolean
}

function deriveFacts(input: ProfileInputs): Facts {
  const { tests, details, info } = input
  return {
    callMode: decideCallMode(tests),
    tier: deriveTier({
      parameterSize: details.parameterSize.trim() || info.parameterSize,
      sizeBytes: info.sizeBytes,
    }),
    context: deriveContext(measureNumber(tests.T9, 'maxUsefulCtxTokens', 0), input.numCtx),
    parallelCalls: measureString(tests.T4, 'parallelCalls', PARALLEL, 'none'),
    argAccuracy: measureNumber(tests.T3, 'argAccuracy', 0),
    callRestraint: tests.T2.pass === true,
    sequentialOk: tests.T5.pass === true,
  }
}

function describeNotes(input: ProfileInputs, facts: Facts): readonly string[] {
  return [
    ...(facts.context.measured ? [] : ['T9 found no usable context; using the minimum']),
    'sampling defaults are not read from the runtime yet',
    ...Object.values(input.tests).flatMap((t) => t.notes),
  ]
}

function speedFields(tests: ProfileInputs['tests']) {
  return {
    tokensPerSec: measureNumber(tests.T0, 'tokensPerSec', 0),
    promptTokensPerSec: measureNumber(tests.T0, 'promptTokensPerSec', 0),
    coldLoadSec: measureNumber(tests.T0, 'coldLoadSec', 0),
    tooSlow: measureBool(tests.T0, 'tooSlow', false),
  }
}

function behaviourFields(tests: ProfileInputs['tests'], facts: Facts) {
  return {
    callMode: facts.callMode,
    nativeTools: tests.T1.pass === true,
    argAccuracy: facts.argAccuracy,
    callRestraint: facts.callRestraint,
    parallelCalls: facts.parallelCalls,
    sequentialOk: facts.sequentialOk,
    jsonReliability: measureNumber(tests.T6, 'jsonReliability', 0),
    jsonWithThinkOk: measureBool(tests.T6, 'jsonWithThinkOk', false),
    textModeOk: tests.T7.pass === true,
    thinking: measureString(tests.T8, 'thinking', THINKING, 'none'),
    thinkLevels: measureStrings(tests.T8, 'thinkLevels', LEVELS),
    thinkOverheadTokens: Math.round(measureNumber(tests.T8, 'thinkOverheadTokens', 0)),
    vision: tests.T10.pass === true,
  }
}

/** Assemble and validate the profile from the eleven test results. Pure. */
export function buildProfile(input: ProfileInputs): ModelProfile {
  const { tests, info, details } = input
  const facts = deriveFacts(input)
  return parseContract(
    ModelProfileSchema,
    {
      model: info.name,
      digest: info.digest,
      runtimeId: input.runtimeId,
      runtimeKind: input.runtimeKind,
      runtimeVersion: input.runtimeVersion,
      probedAt: toIsoTimestamp(input.probedAtMs),
      probeVersion: PROBE_VERSION,
      capabilitiesLabel: describeLabels(details),
      ...behaviourFields(tests, facts),
      ...speedFields(tests),
      maxUsefulCtx: facts.context.maxUsefulCtx,
      recommendedNumCtx: facts.context.recommendedNumCtx,
      memoryGB: Math.round((input.residentBytes / GB) * 100) / 100,
      toolBudget: deriveToolBudget(facts),
      editFormat:
        facts.callMode === 'native' || facts.callMode === 'json' ? 'searchReplace' : 'wholeFile',
      sampling: {},
      tier: facts.tier,
      notes: describeNotes(input, facts),
      tests,
    },
    'model profile',
  )
}
