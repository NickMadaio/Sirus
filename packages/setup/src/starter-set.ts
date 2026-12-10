import type { StarterModel, StarterSet } from '@sirus/app-api'
import { atLeastVersion, buildOf, prefersMlx, sameFamily, type MachineInfo } from './mac-builds.js'

const GIB = 1024 ** 3

/** A faster Mac build of a suggestion, published under another tag in the Ollama library. */
export interface MacBuild {
  readonly name: string
  readonly approxGb: number
  /** The oldest Ollama that runs it (the `requires` in its library entry). */
  readonly minOllama: string
}

/** A suggestion before it is judged against this machine. */
export type Suggestion = Pick<StarterModel, 'name' | 'approxGb' | 'role' | 'kind' | 'note'> & {
  /** One of the SIRUS picks: a small curated set shown first, one click away. */
  readonly pick?: true
  /**
   * The faster MLX build, offered on Macs that run it. Only builds whose library entry keeps
   * tools, thinking and vision are listed: an MLX tag that drops tools would break the tool loop.
   */
  readonly macBuild?: MacBuild
  /** Said on a Mac that runs MLX when this size has no MLX build SIRUS can offer. */
  readonly macHint?: string
}

/** Why a pick stays on the standard build on a Mac that could run MLX. */
const NO_TOOLS_ON_MLX = 'Standard build: the faster Mac build of this size cannot use tools yet.'

/**
 * The suggested models, smallest first within each kind; the SIRUS picks are shown first. The
 * names are public models from the Ollama library; the catalogue changes, so the screen says
 * "example". They live here and nowhere else. Nothing is downloaded until the user clicks "Get it".
 */
export const SUGGESTIONS: readonly Suggestion[] = [
  {
    name: 'qwen3.5:2b',
    approxGb: 2.7,
    role: 'small',
    kind: 'chat',
    note: 'Quick answers and simple tasks on a small machine.',
    pick: true,
    macHint: NO_TOOLS_ON_MLX,
  },
  {
    name: 'qwen3.5:4b',
    approxGb: 3.4,
    role: 'small',
    kind: 'chat',
    note: 'A good everyday model for most laptops.',
    pick: true,
    macHint: NO_TOOLS_ON_MLX,
  },
  {
    name: 'qwen3.5:9b',
    approxGb: 6.6,
    role: 'standard',
    kind: 'chat',
    note: 'A strong all-rounder: research, writing and tools.',
    pick: true,
    macBuild: { name: 'qwen3.5:9b-nvfp4', approxGb: 7.2, minOllama: '0.22.0' },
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

/** The machine as `starterSetFor` needs it: the OS, the chip and the Ollama that answered. */
export type StarterMachine = Pick<MachineInfo, 'platform' | 'arch'> & {
  readonly ollamaVersion?: string | undefined
}

type Offered = Omit<Suggestion, 'macBuild' | 'macHint' | 'pick'> &
  Pick<StarterModel, 'build' | 'hint' | 'pick'>

/** What this machine can run: MLX at all, and a given Mac build. */
interface MacSupport {
  readonly runsMlx: boolean
  readonly canRun: (build: MacBuild) => boolean
}

/** A suggestion as it will be offered: its Mac build when this Mac runs it and it fits. */
function offer(model: Suggestion, mac: MacSupport): Offered {
  const { macBuild, macHint, pick, ...plain } = model
  const base = pick === true ? { ...plain, pick } : plain
  if (macBuild !== undefined && mac.canRun(macBuild))
    return {
      ...base,
      name: macBuild.name,
      approxGb: macBuild.approxGb,
      build: 'mlx',
      hint: 'Faster Mac build (MLX), with tools, thinking and images.',
    }
  return macHint !== undefined && mac.runsMlx ? { ...base, hint: macHint } : base
}

/** Whether a suggestion is installed, and under which tag when that is another build. */
function installedState(
  name: string,
  installed: readonly string[],
): Pick<StarterModel, 'installed' | 'installedAs'> {
  const matches = installed.filter((have) => sameFamily(have, name))
  const [first] = matches
  if (first === undefined) return { installed: false }
  return matches.some((have) => buildOf(have) === buildOf(name))
    ? { installed: true }
    : { installed: true, installedAs: first }
}

/** The picks first, then the rest, each group in catalogue order. */
const picksFirst = (models: readonly Suggestion[]): readonly Suggestion[] => [
  ...models.filter((model) => model.pick === true),
  ...models.filter((model) => model.pick !== true),
]

/**
 * The suggested models for a machine with `totalMemBytes` of memory: what fits in about 60% of
 * it (the smallest one when nothing does), the SIRUS picks first, each marked comfortable or
 * tight, and installed when any build of it is in `installed`. On an Apple-silicon Mac with
 * 32 GB or more and a new enough Ollama, a pick with an audited MLX build is offered as that
 * build; everywhere else the tags are the GGUF ones.
 */
export function starterSetFor(
  totalMemBytes: number,
  installed: readonly string[] = [],
  machine?: StarterMachine,
): StarterSet {
  const memoryGb = Math.round((totalMemBytes / GIB) * 10) / 10
  const fits = (gb: number): boolean => gb <= memoryGb * MAX_SHARE
  const fitting = SUGGESTIONS.filter((model) => fits(model.approxGb))
  const [smallest] = SUGGESTIONS
  const shown = fitting.length > 0 || smallest === undefined ? fitting : [smallest]
  const runsMlx = machine !== undefined && prefersMlx({ ...machine, totalMemBytes })
  const mac: MacSupport = {
    runsMlx,
    canRun: (build) =>
      runsMlx && atLeastVersion(machine.ollamaVersion, build.minOllama) && fits(build.approxGb),
  }
  return {
    memoryGb,
    label: STARTER_LABEL,
    models: picksFirst(shown)
      .map((model) => offer(model, mac))
      .map((model) => ({
        ...model,
        fit: model.approxGb <= memoryGb * COMFORT_SHARE ? 'comfortable' : 'tight',
        ...installedState(model.name, installed),
        pullCommand: `ollama pull ${model.name}`,
      })),
  }
}
