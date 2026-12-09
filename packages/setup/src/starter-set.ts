import type { StarterModel, StarterSet } from '@sirus/app-api'

const GIB = 1024 ** 3

type Pick = Omit<StarterModel, 'pullCommand'>

interface Tier {
  /** The set applies from this much total memory (in GB) up to the next tier. */
  readonly fromGb: number
  readonly models: readonly Pick[]
}

const TINY: Pick = {
  name: 'llama3.2:1b',
  approxGb: 1.3,
  role: 'small',
  note: 'Quick answers on a small machine.',
}
const SMALL: Pick = {
  name: 'llama3.2:3b',
  approxGb: 2,
  role: 'small',
  note: 'Fast; good for routing and short answers.',
}

const PHI: Pick = {
  name: 'phi4:14b',
  approxGb: 9.1,
  role: 'standard',
  note: 'Strong reasoning for its size.',
}
const MISTRAL_SMALL: Pick = {
  name: 'mistral-small3.2:24b',
  approxGb: 15,
  role: 'standard',
  note: 'A strong worker for harder problems.',
}

const SMALLEST_TIER: Tier = { fromGb: 0, models: [TINY] }

/**
 * Example starter models by how much memory the machine has. This is illustration only: the
 * names are public models from the Ollama library that fit the tier, and the catalogue changes,
 * so the screen says "example". A set never takes more than about 60% of the machine's memory,
 * so the system and other apps keep room. Nothing here is downloaded by SIRUS.
 */
export const STARTER_TIERS: readonly Tier[] = [
  SMALLEST_TIER,
  { fromGb: 8, models: [SMALL] },
  {
    fromGb: 12,
    models: [
      SMALL,
      { name: 'llama3.1:8b', approxGb: 4.9, role: 'standard', note: 'A capable all-rounder.' },
    ],
  },
  {
    fromGb: 16,
    models: [
      SMALL,
      { name: 'mistral-nemo:12b', approxGb: 7.1, role: 'standard', note: 'A mid-size worker.' },
    ],
  },
  { fromGb: 24, models: [SMALL, PHI] },
  { fromGb: 32, models: [SMALL, { ...MISTRAL_SMALL, role: 'large' }] },
  { fromGb: 48, models: [SMALL, PHI, { ...MISTRAL_SMALL, role: 'large' }] },
  {
    fromGb: 128,
    models: [
      SMALL,
      MISTRAL_SMALL,
      {
        name: 'llama3.3:70b',
        approxGb: 43,
        role: 'large',
        note: 'The biggest option here; it needs room.',
      },
    ],
  },
]

export const STARTER_LABEL =
  'An example starter set for this much memory. Pick your own if you prefer: the catalogue changes.'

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

function tierFor(memoryGb: number): Tier {
  return STARTER_TIERS.findLast((tier) => tier.fromGb <= memoryGb) ?? SMALLEST_TIER
}

/** The example starter set for a machine with `totalMemBytes` of memory. */
export function starterSetFor(totalMemBytes: number): StarterSet {
  const memoryGb = Math.round((totalMemBytes / GIB) * 10) / 10
  return {
    memoryGb,
    label: STARTER_LABEL,
    models: tierFor(memoryGb).models.map((model) => ({
      ...model,
      pullCommand: `ollama pull ${model.name}`,
    })),
  }
}
