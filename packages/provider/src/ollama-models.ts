import type { LoadedModel, ModelDetails, ModelInfo } from '@sirus/contracts'
import { SirusError } from '@sirus/contracts'
import type { z } from 'zod'
import type { OllamaPs, OllamaShow, OllamaTags } from './ollama-wire.js'

import { FAR_FUTURE, UNKNOWN_CONTEXT } from './constants.js'

function toIso(value: string | undefined): string | undefined {
  if (value === undefined) return undefined
  const time = new Date(value).getTime()
  return Number.isNaN(time) ? undefined : new Date(time).toISOString()
}

function nonEmpty(value: string | undefined): string | undefined {
  return value === undefined || value === '' ? undefined : value
}

export function toModelInfos(tags: z.output<typeof OllamaTags>): readonly ModelInfo[] {
  return tags.models.map((model): ModelInfo => {
    const modifiedAt = toIso(model.modified_at)
    const family = nonEmpty(model.details?.family)
    const parameterSize = nonEmpty(model.details?.parameter_size)
    const quantization = nonEmpty(model.details?.quantization_level)
    const remote =
      nonEmpty(model.remote_host) !== undefined || nonEmpty(model.remote_model) !== undefined
    return {
      name: model.name,
      digest: model.digest,
      sizeBytes: model.size,
      ...(modifiedAt === undefined ? {} : { modifiedAt }),
      ...(family === undefined ? {} : { family }),
      ...(parameterSize === undefined ? {} : { parameterSize }),
      ...(quantization === undefined ? {} : { quantization }),
      ...(remote ? { remote } : {}),
    }
  })
}

function expiry(value: string | undefined): string {
  const iso = toIso(value)
  // Ollama's zero date ("0001-01-01...") and years beyond 9999 both mean "no expiry".
  return iso === undefined || iso.startsWith('0001') ? FAR_FUTURE : iso
}

export function toLoadedModels(ps: z.output<typeof OllamaPs>): readonly LoadedModel[] {
  return ps.models.map((model): LoadedModel => ({
    name: model.name,
    digest: model.digest,
    sizeBytes: model.size,
    vramBytes: model.size_vram ?? 0,
    contextLength:
      model.context_length !== undefined && model.context_length > 0
        ? model.context_length
        : UNKNOWN_CONTEXT,
    expiresAt: expiry(model.expires_at),
  }))
}

function contextLength(info: Readonly<Record<string, unknown>> | undefined): number | undefined {
  if (info === undefined) return undefined
  const key = Object.keys(info).find((name) => name.endsWith('.context_length'))
  const value = key === undefined ? undefined : info[key]
  return typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : undefined
}

const KV_BYTES_PER_ELEMENT = 2

function archNumber(info: Readonly<Record<string, unknown>>, arch: string, key: string) {
  const value = info[`${arch}.${key}`]
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined
}

/** Heads per layer may be one number or a list with one number per layer; the layers sum either way. */
function kvHeadTotal(info: Readonly<Record<string, unknown>>, arch: string, layers: number) {
  const value = info[`${arch}.attention.head_count_kv`]
  if (Array.isArray(value)) {
    const heads = value.filter((entry): entry is number => typeof entry === 'number')
    return heads.length === value.length && heads.length > 0
      ? heads.reduce((sum, entry) => sum + entry, 0)
      : undefined
  }
  const single = archNumber(info, arch, 'attention.head_count_kv')
  return single === undefined ? undefined : single * layers
}

/**
 * KV cache bytes per context token from the architecture: layers x KV heads x (key + value head
 * size) x 2 bytes. Undefined when a needed number is missing, so the caller can fall back.
 */
export function kvBytesPerToken(
  info: Readonly<Record<string, unknown>> | undefined,
): number | undefined {
  const arch = info?.['general.architecture']
  if (info === undefined || typeof arch !== 'string') return undefined
  const layers = archNumber(info, arch, 'block_count')
  const heads = archNumber(info, arch, 'attention.head_count')
  const embedding = archNumber(info, arch, 'embedding_length')
  if (layers === undefined) return undefined
  const kvHeads = kvHeadTotal(info, arch, layers)
  const fallbackHead =
    embedding !== undefined && heads !== undefined ? embedding / heads : undefined
  const keyLength = archNumber(info, arch, 'attention.key_length') ?? fallbackHead
  const valueLength = archNumber(info, arch, 'attention.value_length') ?? keyLength
  if (kvHeads === undefined || keyLength === undefined || valueLength === undefined) {
    return undefined
  }
  return Math.round(kvHeads * (keyLength + valueLength) * KV_BYTES_PER_ELEMENT)
}

export function toModelDetails(name: string, show: z.output<typeof OllamaShow>): ModelDetails {
  const maxContext = contextLength(show.model_info)
  if (maxContext === undefined) {
    throw new SirusError('unsupported', `Ollama did not report a context length for ${name}`)
  }
  const capabilities = new Set(show.capabilities ?? [])
  const family = nonEmpty(show.details?.family)
  const families = show.details?.families ?? (family === undefined ? [] : [family])
  const kv = kvBytesPerToken(show.model_info)
  return {
    name,
    families: families.filter((entry) => entry !== ''),
    parameterSize: show.details?.parameter_size ?? '',
    quantization: show.details?.quantization_level ?? '',
    capabilities: {
      tools: capabilities.has('tools'),
      vision: capabilities.has('vision'),
      thinking: capabilities.has('thinking'),
      embedding: capabilities.has('embedding'),
    },
    maxContext,
    ...(kv === undefined ? {} : { kvBytesPerToken: kv }),
  }
}
