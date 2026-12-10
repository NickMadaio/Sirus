import type { StarterModel, StarterSet } from '@sirus/app-api'

const GIB = 1024 ** 3

/** A suggestion before it is judged against this machine. */
export type Suggestion = Pick<StarterModel, 'name' | 'approxGb' | 'role' | 'kind' | 'note'>

/**
 * The suggested models, smallest first within each kind. The names are public models from the
 * Ollama library; the catalogue changes, so the screen says "example". They live here and nowhere
 * else. Nothing is downloaded until the user clicks "Get it".
 */
export const SUGGESTIONS: readonly Suggestion[] = [
  {
    name: 'qwen3.5:2b',
    approxGb: 2.7,
    role: 'small',
    kind: 'chat',
    note: 'Quick answers and simple tasks on a small machine.',
  },
  {
    name: 'qwen3.5:4b',
    approxGb: 3.4,
    role: 'small',
    kind: 'chat',
    note: 'A good everyday model for most laptops.',
  },
  {
    name: 'qwen3.5:9b',
    approxGb: 6.6,
    role: 'standard',
    kind: 'chat',
    note: 'A strong all-rounder: research, writing and tools.',
  },
  {
    name: 'qwen3.5:27b',
    approxGb: 17,
    role: 'large',
    kind: 'chat',
    note: 'Harder problems that need more thinking.',
  },
  {
    name: 'llama3.3:70b',
    approxGb: 43,
    role: 'large',
    kind: 'chat',
    note: 'The biggest option here; it needs room.',
  },
  {
    name: 'qwen2.5-coder:7b',
    approxGb: 4.7,
    role: 'standard',
    kind: 'coder',
    note: 'Writing and fixing code.',
  },
  {
    name: 'qwen2.5-coder:14b',
    approxGb: 9,
    role: 'standard',
    kind: 'coder',
    note: 'A sharper coder for bigger changes.',
  },
  {
    name: 'qwen3-coder:30b',
    approxGb: 19,
    role: 'large',
    kind: 'coder',
    note: 'The strongest coder here.',
  },
  {
    name: 'qwen3-vl:4b',
    approxGb: 3.3,
    role: 'small',
    kind: 'vision',
    note: 'Reads screenshots and images.',
  },
  {
    name: 'qwen3-vl:8b',
    approxGb: 6.1,
    role: 'standard',
    kind: 'vision',
    note: 'Reads images more carefully.',
  },
]

/** A suggestion may take at most this share of the machine's memory; the rest stays free. */
const MAX_SHARE = 0.6
/** Up to this share it is "comfortable"; above it, a tight fit. */
const COMFORT_SHARE = 0.4

export const STARTER_LABEL =
  'Example suggestions for this much memory. Any model from the Ollama library works: the catalogue changes.'

/** Install help when no runtime answered. */
export const OLLAMA_INSTALL = {
  name: 'Ollama',
  url: 'https://ollama.com/download',
  steps: [
    'Download Ollama from ollama.com and open it.',
    'Come back here and choose "Check again".',
    'SIRUS also works with llama-server and LM Studio if you already use one.',
  ],
} as const

const withoutLatest = (name: string): string => name.replace(/:latest$/, '')

/** An installed name is the suggestion itself, its `:latest` alias, or a quantization of it (`name-q4_K_M`). */
function sameModel(installedName: string, suggested: string): boolean {
  const have = withoutLatest(installedName)
  return have === suggested || have.startsWith(`${suggested}-`)
}

/**
 * The suggested models for a machine with `totalMemBytes` of memory: what fits in about 60% of
 * it (the smallest one when nothing does), each marked comfortable or tight, and installed when
 * its name is in `installed`.
 */
export function starterSetFor(
  totalMemBytes: number,
  installed: readonly string[] = [],
): StarterSet {
  const memoryGb = Math.round((totalMemBytes / GIB) * 10) / 10
  const fitting = SUGGESTIONS.filter((model) => model.approxGb <= memoryGb * MAX_SHARE)
  const [smallest] = SUGGESTIONS
  const shown = fitting.length > 0 || smallest === undefined ? fitting : [smallest]
  return {
    memoryGb,
    label: STARTER_LABEL,
    models: shown.map((model) => ({
      ...model,
      fit: model.approxGb <= memoryGb * COMFORT_SHARE ? 'comfortable' : 'tight',
      installed: installed.some((name) => sameModel(name, model.name)),
      pullCommand: `ollama pull ${model.name}`,
    })),
  }
}
