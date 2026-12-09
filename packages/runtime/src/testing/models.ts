/** Fixtures for runtime tests. For tests only; never imported by product code. */
import type { LoadedModel, ModelDetails, ModelInfo } from '@sirus/contracts'

export const DIGEST = 'sha256-abc123'

export function modelInfo(name: string, patch: Partial<ModelInfo> = {}): ModelInfo {
  return {
    name,
    digest: DIGEST,
    sizeBytes: 2_500_000_000,
    family: 'qwen',
    parameterSize: '4B',
    quantization: 'Q4_K_M',
    ...patch,
  }
}

export function loadedModel(name: string, contextLength: number): LoadedModel {
  return {
    name,
    digest: DIGEST,
    sizeBytes: 3_000_000_000,
    vramBytes: 3_000_000_000,
    contextLength,
    expiresAt: '2026-12-09T12:00:00.000Z',
  }
}

export function details(name: string, patch: Partial<ModelDetails> = {}): ModelDetails {
  return {
    name,
    families: ['qwen'],
    parameterSize: '4B',
    quantization: 'Q4_K_M',
    capabilities: { tools: true, vision: false, thinking: true, embedding: false },
    maxContext: 262_144,
    ...patch,
  }
}
