import type { AppClient, OrchestratorInfo, Settings } from '@sirus/app-api'

/** The decision model the mock offers (the default on every machine; see `@sirus/decision`). */
export const MOCK_DECISION_MODEL = { name: 'tev1:0.8b', approxMb: 830 } as const

interface Access {
  readonly settings: () => Settings
  /** Whether the mock "downloaded" a model (the mock core's pull adds it). */
  readonly installed: (name: string) => boolean
}

/** The orchestrator routes for `?mock`: no model is called; the test answers from a script. */
export function createMockOrchestrator(
  access: Access,
): Pick<AppClient, 'orchestrator' | 'testOrchestrator'> {
  const info = (): OrchestratorInfo => {
    const installed = access.installed(MOCK_DECISION_MODEL.name)
    return {
      enabled: access.settings().orchestrator ?? installed,
      supported: true,
      model: MOCK_DECISION_MODEL.name,
      approxMb: MOCK_DECISION_MODEL.approxMb,
      installed,
      choices: [MOCK_DECISION_MODEL, { name: 'tev1:4b', approxMb: 4400 }],
    }
  }
  return {
    orchestrator: () => Promise.resolve(info()),
    testOrchestrator: () =>
      Promise.resolve(
        info().installed
          ? {
              ok: true as const,
              model: MOCK_DECISION_MODEL.name,
              sample: 'Find the three best-reviewed laptops under $1000 and compare them.',
              skill: { choice: 'research', confidence: 0.82 },
              role: { choice: 'standard', confidence: 0.74 },
              clarify: false,
              ms: 240,
            }
          : {
              ok: false as const,
              error: `${MOCK_DECISION_MODEL.name} is not installed yet. Get it first.`,
            },
      ),
  }
}
