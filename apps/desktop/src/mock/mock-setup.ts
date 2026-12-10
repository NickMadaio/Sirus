import { MOCK_DECISION_MODEL } from './mock-orchestrator.js'
import type {
  ModelSummary,
  PermissionsCheck,
  SetupAccounts,
  SetupBrainFind,
  SetupClient,
  SetupModel,
  SetupModels,
  SetupSearch,
  SetupStatus,
  SetupStep,
} from '@sirus/app-api'
import { AppApiError, SETUP_STEPS } from '@sirus/app-api'
import { SEED_MODELS } from './seed.js'

/** How the mock starts: finished, a fresh first run, or a fresh run with something missing. */
export type MockSetupMode = 'done' | 'fresh' | 'no-runtime' | 'no-models'

const QUESTION =
  'In a few short paragraphs, what is retrieval-augmented generation and when is it worth using? Look it up and give your sources.'

const GB = 1024 ** 3
const UNREACHABLE = [
  ['llama-server', 'llama-server (llama.cpp)', 'http://127.0.0.1:8080'],
  ['lm-studio', 'LM Studio', 'http://127.0.0.1:1234'],
] as const

interface State {
  readonly completed: readonly SetupStep[]
  readonly finished: boolean
  readonly socialX: boolean
  readonly ddgs: boolean
  readonly searxngUrl: string
  readonly brain: string | null
  readonly probed: readonly string[]
  readonly runtimeUp: boolean
}

type MockSuggestion = Omit<NonNullable<SetupModels['starterSet']>['models'][number], 'installed'>

const suggestion = (
  name: string,
  approxGb: number,
  kind: MockSuggestion['kind'],
  note: string,
  fit: MockSuggestion['fit'] = 'comfortable',
): MockSuggestion => ({
  name,
  approxGb,
  role: approxGb > 8 ? 'large' : approxGb > 4 ? 'standard' : 'small',
  kind,
  note,
  fit,
  pullCommand: `ollama pull ${name}`,
})

/** Example suggestions for the mock's 16 GB machine; the mock core's pull marks one installed. */
const MOCK_SUGGESTIONS: readonly MockSuggestion[] = [
  suggestion('qwen3.5:2b', 2.7, 'chat', 'Quick answers and simple tasks on a small machine.'),
  suggestion('qwen3.5:4b', 3.4, 'chat', 'A good everyday model for most laptops.'),
  suggestion(
    'qwen3.5:9b',
    6.6,
    'chat',
    'A strong all-rounder: research, writing and tools.',
    'tight',
  ),
  suggestion('qwen2.5-coder:7b', 4.7, 'coder', 'Writing and fixing code.'),
  suggestion('qwen3-vl:4b', 3.3, 'vision', 'Reads screenshots and images.'),
]

const starterSet = (
  isInstalled: (name: string) => boolean,
): NonNullable<SetupModels['starterSet']> => ({
  memoryGb: 16,
  label:
    'Example suggestions for this much memory. Any model from the Ollama library works: the catalogue changes.',
  models: MOCK_SUGGESTIONS.map((model) => ({ ...model, installed: isInstalled(model.name) })),
})

/** What the mock's brain search finds: a brain another app made, and a plain notes folder. */
const SAMPLE_BRAINS: SetupBrainFind['candidates'] = [
  {
    path: '~/Desktop/Atlas',
    id: 'mock-atlas',
    kind: 'brain',
    name: "Atlas's brain",
    noteCount: 212,
    lastModifiedMs: Date.UTC(2026, 10, 30),
  },
  {
    path: '~/Documents/Notes',
    kind: 'folder',
    name: 'Notes',
    noteCount: 48,
    lastModifiedMs: Date.UTC(2026, 10, 2),
  },
]

function modelRow(model: ModelSummary, probed: readonly string[]): SetupModel {
  const done = probed.includes(model.name)
  return {
    name: model.name,
    sizeBytes: model.sizeBytes,
    loaded: model.loaded,
    embedding: model.capabilities.embedding,
    probe: done ? 'probed' : 'idle',
    ...(model.profile === undefined
      ? {}
      : {
          profile: {
            callMode: model.profile.callMode,
            tier: model.profile.tier,
            toolBudget: model.profile.toolBudget,
          },
        }),
  }
}

/** The setup half of the mock core: in memory, no network, same shapes as the real routes. */
export function createMockSetup(
  mode: MockSetupMode,
  now: () => number,
  /** Whether a model has been "downloaded" (the mock core's pull adds it). */
  isInstalled: (name: string) => boolean = () => false,
): SetupClient {
  let state: State = {
    completed: mode === 'done' ? [...SETUP_STEPS] : [],
    finished: mode === 'done',
    socialX: false,
    ddgs: true,
    searxngUrl: '',
    brain: null,
    probed: [],
    runtimeUp: mode !== 'no-runtime',
  }
  const set = (patch: Partial<State>): void => {
    state = { ...state, ...patch }
  }
  const status = (): SetupStatus => ({
    firstRunNeeded: !state.finished,
    completedSteps: SETUP_STEPS.filter((step) => state.completed.includes(step)),
    ...(state.finished ? { completedAt: new Date(now()).toISOString() } : {}),
    tryIt: { question: QUESTION },
  })
  const models = (): SetupModels => ({
    runtimes: [
      {
        kind: 'ollama',
        name: 'Ollama',
        baseUrl: 'http://127.0.0.1:11434',
        reachable: state.runtimeUp,
        selected: true,
        ...(state.runtimeUp
          ? { version: '0.0.0-mock', modelCount: mode === 'no-models' ? 0 : SEED_MODELS.length }
          : {}),
      },
      ...UNREACHABLE.map(([kind, name, baseUrl]) => ({
        kind,
        name,
        baseUrl,
        reachable: false,
        selected: false,
      })),
    ],
    ...(state.runtimeUp
      ? {
          orchestrator: {
            ...MOCK_DECISION_MODEL,
            installed: isInstalled(MOCK_DECISION_MODEL.name),
          },
        }
      : {}),
    models:
      state.runtimeUp && mode !== 'no-models'
        ? SEED_MODELS.map((m) => modelRow(m, state.probed))
        : [],
    ...(state.runtimeUp
      ? { starterSet: starterSet(isInstalled) }
      : {
          install: {
            name: 'Ollama',
            url: 'https://ollama.com/download',
            steps: [
              'Download Ollama from ollama.com and open it.',
              'Come back here and choose "Check again".',
            ],
          },
        }),
    probing: false,
  })
  const search = (url?: string): SetupSearch => ({
    searxng: {
      found: url !== undefined && url !== '',
      ...(url ? { url } : {}),
      tried: url ? [url] : ['http://127.0.0.1:8888', 'http://127.0.0.1:8080'],
    },
    fallback: {
      enabled: state.ddgs,
      ready: true,
      note: 'With no key, no SearXNG and no local search tools, SIRUS sends your search words to Tavily, a cloud service. Local search tools (installed from Settings) run on this computer and are tried first.',
    },
    keys: {
      supported: false,
      note: 'Brave and Tavily keys are coming soon. They will be kept in your computer’s keychain, never in a file.',
    },
    current: {
      ...(state.searxngUrl === '' ? {} : { searxngUrl: state.searxngUrl }),
      ddgs: state.ddgs,
    },
  })
  const accounts = (): SetupAccounts => ({
    x: {
      enabled: state.socialX,
      note: 'Off by default. When on, social search also looks at X through a web search of the site.',
    },
    reddit: {
      available: false,
      note: 'Reddit works without an account today. Signing in with your own Reddit app (OAuth) comes later.',
    },
    cloud: {
      available: false,
      note: 'Cloud models (an Anthropic or OpenAI key) are optional and come later.',
    },
  })

  return {
    status: () => Promise.resolve(status()),
    completeStep: (step) => {
      if (!SETUP_STEPS.includes(step))
        return Promise.reject(new AppApiError('validation', 'Not a setup step.', 422))
      set({ completed: [...new Set([...state.completed, step])] })
      return Promise.resolve(status())
    },
    finish: () => {
      set({ finished: true, completed: [...SETUP_STEPS] })
      return Promise.resolve(status())
    },
    models: () => Promise.resolve(models()),
    useRuntime: () => Promise.resolve(models()),
    probe: (body = {}) => {
      if (body.model === undefined) {
        const loaded = SEED_MODELS.filter((m) => m.loaded && !state.probed.includes(m.name))
        set({ probed: [...state.probed, ...loaded.map((m) => m.name)] })
        const names = loaded.map((m) => m.name)
        return Promise.resolve(
          names.length === 0
            ? {
                status: 'nothing_to_do' as const,
                message: 'No loaded model needs probing.',
                started: names,
              }
            : { status: 'started' as const, message: 'Probing in the background.', started: names },
        )
      }
      const target = SEED_MODELS.find((m) => m.name === body.model)
      if (target === undefined)
        return Promise.resolve({
          status: 'refused' as const,
          message: `"${body.model}" is not installed.`,
          started: [],
        })
      if (!target.loaded && body.allowLoad !== true) {
        return Promise.resolve({
          status: 'needs_consent' as const,
          message: `${target.name} is not loaded. Loading it would take about a minute and use ${(target.sizeBytes / GB).toFixed(1)} GB. Nothing else would be unloaded.`,
          started: [],
        })
      }
      set({ probed: [...state.probed, target.name] })
      return Promise.resolve({
        status: 'started' as const,
        message: `Probing ${target.name}.`,
        started: [target.name],
      })
    },
    brain: () =>
      Promise.resolve({
        status: state.brain === null ? ('choose' as const) : ('found' as const),
        reason:
          state.brain === null
            ? 'The scan found brains and note folders; let the user pick.'
            : 'Found through settings.',
        ...(state.brain === null
          ? {}
          : {
              brain: {
                path: state.brain,
                id: 'mock-brain',
                mode: 'created' as const,
                readOnly: false,
                name: 'Mock brain',
              },
              source: 'settings' as const,
            }),
        candidates: SAMPLE_BRAINS,
        defaultPath: '~/Documents/Brain',
        scanned: true,
      }),
    applyBrain: (body) => {
      set({ brain: body.path })
      return Promise.resolve({
        brain: {
          path: body.path,
          id: 'mock-brain',
          mode: body.action === 'adopt' ? ('adopted' as const) : ('created' as const),
          readOnly: false,
          name: 'Mock brain',
        },
        locator: 'written' as const,
        notes:
          body.action === 'adopt'
            ? ['Your existing files were not moved, renamed or changed.']
            : [],
      })
    },
    search: (url) => Promise.resolve(search(url)),
    applySearch: (body) => {
      set({ ddgs: body.ddgs, searxngUrl: body.searxngUrl ?? '' })
      return Promise.resolve(search(body.searxngUrl))
    },
    accounts: () => Promise.resolve(accounts()),
    applyAccounts: (body) => {
      set({ socialX: body.socialX })
      return Promise.resolve(accounts())
    },
    permissions: () =>
      Promise.resolve({
        platform: 'darwin',
        osPrompts: true,
        explanation:
          'To use apps on your Mac, SIRUS needs a few permissions that macOS controls. Press Grant on each one you want: macOS asks you then, you can say no, and you can change it later in System Settings.',
        items: [
          {
            id: 'accessibility',
            name: 'Accessibility',
            why: 'Lets SIRUS read what is on screen in an app and click or type in it, only in apps you approve.',
          },
          {
            id: 'screenRecording',
            name: 'Screen Recording',
            why: 'Lets SIRUS read text from a window when an app does not describe itself. SIRUS does not record video.',
          },
        ],
        blockedApps: {
          appNames: ['Keychain Access', 'Passwords', 'Wallet'],
          bundleIds: ['com.apple.keychainaccess'],
          bundlePatterns: ['^com\\.1password\\.'],
          titleMarkers: ['Private Browsing', 'Incognito'],
        },
        computerUse: { enabled: false, helperInstalled: false },
        canCheck: false,
        checkNote: 'Computer use is off. Turn on "Let SIRUS use apps on this Mac" in Settings.',
      }),
    checkPermissions: () =>
      Promise.resolve<PermissionsCheck>({ status: 'unavailable', reason: 'Computer use is off.' }),
  }
}
