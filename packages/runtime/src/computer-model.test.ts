import type { ModelProfile } from '@sirus/contracts'
import { describe, expect, it } from 'vitest'
import { computerModelFor, isStrongEnough, NO_COMPUTER_MODEL } from './computer-model.js'
import { loadedModel, modelInfo } from './testing/models.js'
import type { ModelView } from './routing.js'

const GB = 1e9
const big = (name: string, b: string, sizeBytes = 6 * GB) =>
  modelInfo(name, { parameterSize: b, sizeBytes })

function view(models: ReturnType<typeof big>[], loaded: string[], profiles = new Map()): ModelView {
  const resident = loaded.map((name) => loadedModel(name, 16384))
  return { roster: models, loaded: resident, resident, profiles }
}

describe('isStrongEnough', () => {
  it('needs about 7B or more', () => {
    expect(isStrongEnough(big('a', '4.2B'), undefined)).toBe(false)
    expect(isStrongEnough(big('a', '9.7B'), undefined)).toBe(true)
    expect(isStrongEnough(big('a', '7B'), undefined)).toBe(true)
  })
  it('estimates from the file size and quantization when no parameter count is known', () => {
    const q4 = (sizeBytes: number) =>
      modelInfo('a', { sizeBytes, parameterSize: undefined, quantization: 'Q4_K_M' })
    expect(isStrongEnough(q4(3.3 * GB), undefined)).toBe(false)
    expect(isStrongEnough(q4(6.6 * GB), undefined)).toBe(true)
    // The same file is far fewer parameters at 16 bits than at 4.
    const f16 = modelInfo('a', {
      sizeBytes: 6.6 * GB,
      parameterSize: undefined,
      quantization: 'F16',
    })
    expect(isStrongEnough(f16, undefined)).toBe(false)
    const q8 = modelInfo('a', { sizeBytes: 9 * GB, parameterSize: undefined, quantization: 'Q8_0' })
    expect(isStrongEnough(q8, undefined)).toBe(true)
  })

  it('fails closed when neither the parameter count nor the quantization is known', () => {
    const unknown = modelInfo('a', {
      sizeBytes: 40 * GB,
      parameterSize: undefined,
      quantization: undefined,
    })
    expect(isStrongEnough(unknown, undefined)).toBe(false)
    const odd = modelInfo('a', {
      sizeBytes: 40 * GB,
      parameterSize: undefined,
      quantization: 'weird',
    })
    expect(isStrongEnough(odd, undefined)).toBe(false)
  })

  it('refuses a model whose probe says it cannot call tools', () => {
    const chatOnly = { callMode: 'chatOnly' } as ModelProfile
    expect(isStrongEnough(big('a', '30B'), chatOnly)).toBe(false)
  })
})

describe('computerModelFor', () => {
  const small = big('qwen:4b', '4.2B', 3.3 * GB)
  const mid = big('qwen:9b', '9.7B')
  const huge = big('qwen:27b', '27B', 17 * GB)

  it('keeps the chat model when it is strong enough', () => {
    expect(
      computerModelFor({
        parent: mid,
        parentProfile: undefined,
        view: view([mid, huge], ['qwen:9b', 'qwen:27b']),
      }),
    ).toBe('qwen:9b')
  })

  it('moves a weak chat model to the strongest loaded one', () => {
    const v = view([small, mid, huge], ['qwen:4b', 'qwen:9b', 'qwen:27b'])
    expect(computerModelFor({ parent: small, parentProfile: undefined, view: v })).toBe('qwen:27b')
  })

  it('never picks a model that is not loaded', () => {
    const v = view([small, mid], ['qwen:4b'])
    expect(computerModelFor({ parent: small, parentProfile: undefined, view: v })).toBe(
      NO_COMPUTER_MODEL,
    )
  })

  it('says there is none when only a weak model is available, or nothing is known', () => {
    expect(computerModelFor({ parent: small, parentProfile: undefined, view: undefined })).toBe(
      NO_COMPUTER_MODEL,
    )
  })
})
