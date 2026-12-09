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
    return {
      name: model.name,
      digest: model.digest,
      sizeBytes: model.size,
      ...(modifiedAt === undefined ? {} : { modifiedAt }),
      ...(family === undefined ? {} : { family }),
      ...(parameterSize === undefined ? {} : { parameterSize }),
      ...(quantization === undefined ? {} : { quantization }),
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

export function toModelDetails(name: string, show: z.output<typeof OllamaShow>): ModelDetails {
  const maxContext = contextLength(show.model_info)
  if (maxContext === undefined) {
    throw new SirusError('unsupported', `Ollama did not report a context length for ${name}`)
  }
  const capabilities = new Set(show.capabilities ?? [])
  const family = nonEmpty(show.details?.family)
  const families = show.details?.families ?? (family === undefined ? [] : [family])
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
  }
}
