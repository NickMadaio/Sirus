import type { ModelSummary, ProjectSummary, Settings } from '@sirus/app-api'

export const GENERAL_ID = 'general'

/** A project before its chat counts are worked out. */
export type MockProjectRow = Pick<ProjectSummary, 'id' | 'name' | 'folder' | 'kind'>

/** A fake General plus two folder projects, under a made-up home. */
export const SEED_PROJECT_ROWS: readonly MockProjectRow[] = [
  { id: GENERAL_ID, name: 'General', folder: '/Users/demo/SIRUS/General', kind: 'general' },
  { id: 'p_research', name: 'Research', folder: '/Users/demo/SIRUS/Research', kind: 'folder' },
  { id: 'p_code', name: 'Code', folder: '/Users/demo/Projects/code', kind: 'folder' },
]

const GIB = 1024 ** 3

export const SEED_MODELS: readonly ModelSummary[] = [
  {
    name: 'qwen3:32b',
    sizeBytes: Math.round(19.8 * GIB),
    family: 'qwen3',
    capabilities: { tools: true, vision: false, thinking: true, embedding: false },
    loaded: true,
    ownedBySirus: true,
    contextLength: 65536,
    loadedBytes: Math.round(23 * GIB),
    profile: { callMode: 'native', tier: 'standard', toolBudget: 12 },
  },
  {
    // Loaded by another app: SIRUS shows it, never unloads it.
    name: 'llama3.2:3b',
    sizeBytes: Math.round(2 * GIB),
    family: 'llama',
    capabilities: { tools: true, vision: false, thinking: false, embedding: false },
    loaded: true,
    ownedBySirus: false,
    contextLength: 8192,
    loadedBytes: Math.round(3.2 * GIB),
    profile: { callMode: 'native', tier: 'small', toolBudget: 6 },
  },
  {
    name: 'gemma3:12b',
    sizeBytes: Math.round(8.1 * GIB),
    family: 'gemma3',
    capabilities: { tools: true, vision: true, thinking: false, embedding: false },
    loaded: false,
    ownedBySirus: false,
    contextLength: 32768,
    profile: { callMode: 'json', tier: 'small', toolBudget: 8 },
  },
  {
    name: 'llama3.3:70b',
    sizeBytes: Math.round(42.5 * GIB),
    family: 'llama',
    capabilities: { tools: true, vision: false, thinking: false, embedding: false },
    loaded: false,
    ownedBySirus: false,
    profile: { callMode: 'native', tier: 'large', toolBudget: 16 },
  },
]

export const SEED_SETTINGS: Settings = {
  runtime: { kind: 'ollama', baseUrl: 'http://127.0.0.1:11434' },
  defaultModel: 'qwen3:32b',
  orchestrator: false,
  search: { ddgs: true },
  shortcut: 'Control+Option+Space',
  workspaceRoots: ['~/Projects'],
  screen: { enabled: false },
  browser: { enabled: false },
}
