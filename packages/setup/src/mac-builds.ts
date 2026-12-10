/**
 * Faster Mac builds of a model. Ollama publishes some models in an MLX build (`<model>:9b-mlx`,
 * `<model>:9b-nvfp4`, `<model>:9b-mxfp8`) and some with multi-token prediction
 * (`<model>:9b-mtp-q4_K_M`) beside the plain GGUF tag.
 * Ollama runs MLX builds on Apple silicon with 32 GB or more; below that it falls back to
 * llama.cpp, so smaller Macs, Intel Macs, Windows and Linux keep the GGUF tag.
 */

const GIB = 1024 ** 3

/** Ollama's MLX path applies from this much memory. A 32 GB Mac reports exactly 32 GiB. */
export const MLX_MIN_GB = 32

/** What decides the build: the OS, the chip and the memory. */
export interface MachineInfo {
  readonly platform: NodeJS.Platform
  /** `process.arch`. Unknown means "do not assume Apple silicon". */
  readonly arch?: string | undefined
  readonly totalMemBytes: number
}

export type ModelBuild = 'gguf' | 'mlx' | 'mtp'

/** True on an Apple-silicon Mac with enough memory for Ollama's MLX runner. */
export function prefersMlx(machine: MachineInfo): boolean {
  return (
    machine.platform === 'darwin' &&
    machine.arch === 'arm64' &&
    machine.totalMemBytes >= MLX_MIN_GB * GIB
  )
}

/** A build word (`-mlx`, `-mtp`, `-nvfp4`, `-mxfp8`) of the tag, and everything after it. */
const FAST_BUILD = /-(mlx|mtp|nvfp4|mxfp8)(?:-.*)?$/

const withoutLatest = (name: string): string => name.replace(/:latest$/, '')

/** The tag with `:latest` and any `-mlx…` / `-mtp…` / `-nvfp4…` / `-mxfp8…` suffix removed. */
export function familyOf(name: string): string {
  return withoutLatest(name).replace(FAST_BUILD, '')
}

/** Which build a tag names: `mtp`, an MLX one (`mlx`, `nvfp4`, `mxfp8`), or plain GGUF. */
export function buildOf(name: string): ModelBuild {
  const word = FAST_BUILD.exec(withoutLatest(name))?.[1]
  if (word === undefined) return 'gguf'
  return word === 'mtp' ? 'mtp' : 'mlx'
}

const versionParts = (version: string): readonly number[] | null => {
  const found = /^(\d+)\.(\d+)(?:\.(\d+))?/.exec(version)
  return found === null ? null : [Number(found[1]), Number(found[2]), Number(found[3] ?? 0)]
}

/** True when `version` (as Ollama reports it) is at least `minimum`. Unknown counts as too old. */
export function atLeastVersion(version: string | undefined, minimum: string): boolean {
  const have = version === undefined ? null : versionParts(version)
  const want = versionParts(minimum)
  if (have === null || want === null) return false
  for (const [index, part] of want.entries()) {
    const mine = have[index] ?? 0
    if (mine !== part) return mine > part
  }
  return true
}

/**
 * An installed name is the same model as a suggestion when they share a family, whatever the
 * build, or when it is a quantization of it (`<model>:9b-q4_K_M`). Another size never matches.
 */
export function sameFamily(installedName: string, suggested: string): boolean {
  const have = familyOf(installedName)
  const want = familyOf(suggested)
  return have === want || have.startsWith(`${want}-`)
}
